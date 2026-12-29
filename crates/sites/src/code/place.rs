// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The components a project has, and one more use of them: it is written as the project already uses it when it does,
//! else with words to change for all it needs. The file it goes in is told where it comes from.
use super::files::{File, Files, Sort, Unit, literal};
use super::markup::{Attr, Kind, Node, Val, pascal};
use super::style::{Splice, lead};
use crate::model::{Cannot, Component};
use std::collections::{BTreeMap, BTreeSet};
use std::ops::Range;

/// What some code needs its file to know: how it is called there, whose it is, what that one calls it.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
struct Need {
    name: String,
    /// A file of the project, or the name of a library.
    from: String,
    ours: bool,
    of: String,
}

pub fn id(u: &Unit) -> String {
    format!("{}#{}", u.0, u.1)
}
fn unit(id: &str) -> Option<Unit> {
    id.rsplit_once('#').map(|(f, n)| (f.into(), n.into()))
}
fn letter(c: char) -> bool {
    c.is_alphanumeric() || matches!(c, '_' | '$')
}
/// `BlogCard.astro` is a `BlogCard`, and `blog-card.vue` too.
fn called(u: &Unit) -> String {
    if !u.1.is_empty() {
        return u.1.clone();
    }
    let mut way = u.0.rsplit('/').map(|p| p.split('.').next().unwrap_or(p));
    let name = way.next().filter(|n| *n != "index").or(way.next()).unwrap_or_default();
    pascal(&name.replace(['_', ' '], "-"))
}
/// What others ask the file for to have it; nothing when it keeps it for itself.
fn given(f: &File, of: &str) -> Option<String> {
    if f.page() || f.code.main == of {
        return Some("default".into());
    }
    let t = &f.text;
    let ends = |i: usize| !t[i + of.len()..].starts_with(letter);
    if ["function ", "const ", "let ", "var ", "class ", "async function "].iter().any(|k| {
        let said = format!("export {k}{of}");
        t.match_indices(&said).any(|(i, _)| ends(i + said.len() - of.len()))
    }) {
        return Some(of.into());
    }
    // `export { Card, Inner as Body }`
    let lists = t.match_indices("export {").filter_map(|(i, k)| Some(&t[i + k.len()..i + t[i..].find('}')?]));
    let all = lists.flat_map(|l| l.split(',')).filter_map(|p| {
        let mut w = p.split_whitespace();
        let (name, last) = (w.next()?, w.next_back());
        (name == of).then(|| last.unwrap_or(name).to_string())
    });
    all.into_iter().next()
}
/// `CardHeader` is a part of the `Card` of its file: it is nothing alone.
fn whose<'a>(f: &'a File, of: &str) -> Option<&'a str> {
    f.code.makes.iter().map(|m| m.0.as_str()).find(|m| of.strip_prefix(m).is_some_and(|r| r.starts_with(char::is_uppercase)) && m.starts_with(char::is_uppercase) && !f.code.tops(m).is_empty())
}
/// Whether all a component shows is what it is given: `<div {...props} />`.
fn hollow(f: &File, of: &str) -> bool {
    let tops = f.code.tops(of);
    let [n] = tops[..] else { return false };
    let e = &f.code.all[n];
    let alone = ["input", "textarea", "img", "hr", "br", "video", "iframe", "svg"].iter().any(|k| e.name.to_lowercase().contains(k)) || e.name.contains("Separator");
    e.below.is_empty() && !alone && f.text[e.open.clone()].contains("{...")
}
/// All those that can be put on a page, in their folders.
pub fn components(files: &Files) -> Vec<Component> {
    // What pages are drawn in, and the pages.
    let outside: BTreeSet<Unit> = files.pages().iter().flat_map(|p| files.drawing(&p.0, &p.1)).collect();
    let pages: BTreeSet<String> = files.pages().into_iter().map(|p| p.0).collect();
    let mut all: Vec<Unit> = vec![];
    for (n, f) in files.all.iter().filter(|f| f.1.page() || f.1.jsx()) {
        let holds = |i: &super::markup::Import| files.meant(n, &f.text[i.from.clone()]).is_some_and(|to| pages.contains(&to));
        if outside.iter().any(|o| o.0 == *n) || f.code.all.iter().any(|e| e.name == "html") || f.code.imports.iter().any(holds) {
            continue;
        }
        if f.page() {
            all.push((n.clone(), String::new()))
        } else {
            all.extend(f.code.makes.iter().filter(|m| m.0.starts_with(char::is_uppercase) && !f.code.tops(&m.0).is_empty() && given(f, &m.0).is_some() && whose(f, &m.0).is_none()).map(|m| (n.clone(), m.0.clone())))
        }
    }
    let mut used: BTreeMap<Unit, Vec<(&str, usize)>> = BTreeMap::new();
    for (g, f) in files.all.iter().filter(|f| f.1.page() || f.1.jsx()) {
        for (n, e) in f.code.all.iter().enumerate().filter(|n| n.1.made()) {
            if let Some(u) = files.unit(g, &e.name) {
                used.entry(u).or_default().push((g, n))
            }
        }
    }
    let none = vec![];
    let mut out: Vec<Component> = all.into_iter().filter_map(|u| {
        let uses = used.get(&u).unwrap_or(&none);
        recipe(files, &u, uses)?;
        let folder = u.0.rsplit('/').nth(1).unwrap_or_default().to_string();
        let wide = |e: &Node| matches!(e.name.as_str(), "section" | "header" | "footer" | "nav" | "main" | "aside");
        let f = &files.all[&u.0];
        let wide = f.code.tops(&u.1).into_iter().any(|n| wide(&f.code.all[n]) || f.code.all[n].name == "template" && f.code.elements(n).into_iter().any(|n| wide(&f.code.all[n])));
        Some(Component { id: id(&u), name: called(&u), folder, wide, uses: uses.len() })
    }).collect();
    // The small pieces a project got from a library come after its own.
    out.sort_by_key(|c| (c.folder == "ui", c.folder.clone(), c.name.to_lowercase()));
    out
}

/// What Astro is told of when a piece comes alive in the browser: `client:load`.
fn wakes(a: &Attr) -> bool {
    a.name.starts_with("client:") && !matches!(a.value, Val::Code(_) | Val::Mixed(_))
}
/// Whether nothing of some code is worked out where it is.
fn whole(f: &File, n: &Node) -> bool {
    let known = |at: &Range<usize>| {
        let t = f.text[at.clone()].trim();
        literal(t).is_some() || matches!(t, "true" | "false") || t.parse::<f64>().is_ok()
    };
    match n.kind {
        Kind::Words => true,
        Kind::Code => n.below.is_empty() && known(&n.inner),
        Kind::Element => {
            n.list.is_none() && n.given.is_empty() && n.attrs.iter().all(|a| match &a.value {
                _ if a.name.starts_with(['.', '@', '#', '{']) || a.name.contains(':') && f.sort != Sort::Vue && !wakes(a) => false,
                Val::Words(_) | Val::None => !a.name.starts_with("v-"),
                Val::Code(at) => known(at),
                Val::Mixed(_) => false,
            }) && n.below.iter().all(|c| whole(f, &f.code.all[*c]))
        }
    }
}
/// What the names in some code are.
fn needs(files: &Files, file: &str, n: usize, out: &mut BTreeSet<Need>) -> Option<()> {
    let f = files.all.get(file)?;
    let e = &f.code.all[n];
    if e.made() {
        let name = e.name.split('.').next()?.to_string();
        out.insert(match f.code.imports.iter().find(|i| i.name == name) {
            Some(i) => {
                let from = &f.text[i.from.clone()];
                match files.meant(file, from).filter(|_| files.ours(from)) {
                    Some(to) => Need { name, from: to, ours: true, of: i.of.clone() },
                    None => Need { name, from: from.into(), ours: false, of: i.of.clone() },
                }
            }
            None if name == "Fragment" && f.sort == Sort::Astro => return e.below.iter().try_for_each(|c| needs(files, file, *c, out)),
            None => {
                let of = given(f, &name)?;
                Need { name, from: file.into(), ours: true, of }
            }
        });
    }
    e.below.iter().try_for_each(|c| needs(files, file, *c, out))
}
fn recipe(files: &Files, u: &Unit, uses: &[(&str, usize)]) -> Option<(String, BTreeSet<Need>)> {
    // As it is used already, and best where nothing is said of its look there.
    let mut good: Vec<(bool, String, BTreeSet<Need>)> = uses.iter().filter_map(|(g, n)| {
        let f = files.all.get(*g)?;
        let e = &f.code.all[*n];
        let mut all = BTreeSet::new();
        needs(files, g, *n, &mut all)?;
        whole(f, e).then(|| (e.attrs.iter().any(|a| matches!(a.name.as_str(), "class" | "className" | "style")), super::change::unnamed(f, *n), all))
    }).collect();
    good.sort_by_key(|g| g.0);
    if let Some((_, code, all)) = good.into_iter().next() {
        return Some((code, all));
    }
    let f = files.all.get(&u.0)?;
    let (name, mut attrs, mut words) = (called(u), String::new(), String::new());
    for (n, kind, needed) in props(f, &u.1) {
        if n == "children" {
            words = said(&name);
            continue;
        }
        if !needed {
            continue;
        }
        // One who uses it says what suits.
        let there = uses.iter().find_map(|(g, i)| {
            let g = files.all.get(*g)?;
            g.given(&g.code.all[*i], &n)
        }).filter(|v| !v.contains(['"', '{', '<', '&', '\\', '\n']));
        attrs += &match (there, example(&n, &kind)?) {
            (Some(v), Example::Words(_)) => format!(" {n}=\"{v}\""),
            (_, Example::Words(w)) => format!(" {n}=\"{w}\""),
            (_, Example::Code(c)) if f.sort == Sort::Vue => format!(" :{n}=\"{c}\""),
            (_, Example::Code(c)) => format!(" {n}={{{c}}}"),
        }
    }
    // One that comes alive where it is used is no good without it.
    if let Some((g, a)) = uses.iter().find_map(|(g, n)| files.all.get(*g).and_then(|g| Some((g, g.code.all[*n].attrs.iter().find(|a| wakes(a))?)))) {
        attrs += &match &a.value {
            Val::Words(w) => format!(" {}=\"{}\"", a.name, &g.text[w.clone()]),
            _ => format!(" {}", a.name),
        }
    }
    let slot = match f.sort {
        Sort::Astro | Sort::Vue => f.code.all.iter().any(|e| e.name == "slot" && e.attr("name").is_none()),
        Sort::Svelte => f.text.contains("@render children") || f.code.all.iter().any(|e| e.name == "slot"),
        _ => false,
    };
    if slot || words.is_empty() && hollow(f, &u.1) {
        // What goes in it is only known where it is used.
        if f.code.makes.iter().any(|m| whose(f, &m.0) == Some(&u.1)) {
            return None;
        }
        words = said(&name)
    }
    let code = if words.is_empty() { format!("<{name}{attrs} />") } else { format!("<{name}{attrs}>{words}</{name}>") };
    let of = given(f, &u.1)?;
    Some((code, [Need { name, from: u.0.clone(), ours: true, of }].into()))
}

enum Example {
    Words(String),
    Code(&'static str),
}
/// `ctaLabel` as words to change: `Cta label`.
fn said(name: &str) -> String {
    let mut out = String::new();
    for c in name.chars() {
        match c {
            '_' | '-' => out.push(' '),
            c if c.is_uppercase() && !out.is_empty() => {
                out.push(' ');
                out.extend(c.to_lowercase())
            }
            c if out.is_empty() => out.extend(c.to_uppercase()),
            c => out.push(c),
        }
    }
    out
}
fn example(name: &str, kind: &str) -> Option<Example> {
    let k = kind.trim();
    let low = name.to_lowercase();
    if let Some(one) = k.split('|').map(str::trim).find(|p| p.starts_with(['\'', '"'])) {
        return literal(one).map(Example::Words);
    }
    let words = matches!(k, "string" | "String" | "ReactNode" | "React.ReactNode" | "Snippet") || k.is_empty() || k.split('|').any(|p| p.trim() == "string");
    if words {
        // Without its kind, some names say that it is no words.
        if k.is_empty() && (low.contains("icon") || low.starts_with("on") && name[2..].starts_with(char::is_uppercase)) {
            return None;
        }
        return Some(Example::Words(if ["href", "url", "link", "to"].iter().any(|e| low.ends_with(e)) { "/".into() } else if low.ends_with("src") || low.contains("image") { return None } else { said(name) }));
    }
    Some(Example::Code(match k {
        "number" | "Number" => "1",
        "boolean" | "Boolean" => "true",
        k if k.contains("=>") => "() => {}",
        k if k.ends_with("[]") || k.starts_with("Array<") || k == "Array" => "[]",
        _ => return None,
    }))
}

/// Up to the sign that closes the one `t` begins with, both left out.
fn within(t: &str) -> Option<&str> {
    let (mut deep, mut quote) = (0, None);
    for (i, c) in t.char_indices() {
        match (quote, c) {
            (Some(q), c) if c == q => quote = None,
            (Some(_), _) => {}
            (None, '\'' | '"' | '`') => quote = Some(c),
            (None, '{' | '(' | '[') => deep += 1,
            (None, '}' | ')' | ']') => {
                deep -= 1;
                if deep == 0 {
                    return t.get(1..i);
                }
            }
            _ => {}
        }
    }
    None
}
/// The parts of a list or of a type, what is inside others left whole.
fn parts(t: &str) -> Vec<&str> {
    let (mut deep, mut from, mut out) = (0i32, 0, vec![]);
    let mut last = ' ';
    for (i, c) in t.char_indices() {
        match c {
            '{' | '(' | '[' | '<' => deep += 1,
            '>' if last == '=' => {}
            '}' | ')' | ']' | '>' => deep -= 1,
            ',' | ';' | '\n' if deep == 0 => {
                out.push(t[from..i].trim());
                from = i + 1
            }
            _ => {}
        }
        last = c
    }
    out.push(t[from..].trim());
    out.retain(|p| !p.is_empty() && !p.starts_with("//") && !p.starts_with("/*") && !p.starts_with('*'));
    out
}
/// What a component takes: each name, the kind of it, and whether it needs it.
fn props(f: &File, of: &str) -> Vec<(String, String, bool)> {
    let t = &f.text;
    // `type Props = { … }`, `interface Props { … }`.
    let kinds = |name: &str| ["type ", "interface "].iter().find_map(|k| {
        let said = format!("{k}{name}");
        let i = t.match_indices(&said).map(|m| m.0 + said.len()).find(|i| !t[*i..].starts_with(letter))?;
        within(&t[i + t[i..].find('{')?..])
    });
    let read = |body: &str| parts(body).into_iter().filter_map(|p| {
        let (n, k) = p.split_once(':')?;
        let n = n.trim().trim_start_matches("readonly ").trim_matches(['\'', '"']);
        let (n, needed) = (n.trim_end_matches('?'), !n.ends_with('?'));
        n.chars().all(letter).then(|| (n.to_string(), k.trim().to_string(), needed))
    }).collect::<Vec<_>>();
    if f.page() {
        if let Some(i) = t.find("defineProps(") {
            let Some(b) = t[i..].find('{').filter(|b| *b < 14).and_then(|b| within(&t[i + b..])) else { return vec![] };
            // `title: String`, `title: { type: String, required: true }`.
            return read(b).into_iter().filter(|p| !p.1.contains("default")).map(|(n, k, _)| {
                let kind = k.split("type:").nth(1).unwrap_or(&k).split(|c: char| !letter(c)).find(|w| !w.is_empty()).unwrap_or_default().to_string();
                let needed = kind == "String" || k.contains("required: true");
                (n, kind, needed)
            }).collect();
        }
        let body = t.find("defineProps<").map(|i| i + 12).or_else(|| t.find("$props()").and_then(|e| t[..e].rfind("}:").map(|i| i + 2)));
        let body = match body {
            Some(i) if t[i..].trim_start().starts_with('{') => within(t[i..].trim_start()),
            Some(i) => kinds(t[i..].trim_start().split(|c: char| !letter(c)).next().unwrap_or_default()),
            None => kinds("Props"),
        };
        if let Some(b) = body {
            return read(b);
        }
        // `export let title;` and `const { title, text } = Astro.props`.
        let lets = t.match_indices("export let ").filter_map(|(i, k)| t[i + k.len()..].split([';', '\n']).next()).filter(|l| !l.contains('=')).map(|l| {
            let (n, k) = l.split_once(':').unwrap_or((l, ""));
            (n.trim().to_string(), k.trim().to_string(), true)
        });
        let loose = ["= Astro.props", "= $props()"].iter().find_map(|k| t.find(k)).and_then(|e| Some(&t[t[..e].rfind('{')? + 1..t[..e].rfind('}')?]));
        return lets.chain(loose.map(parts).into_iter().flatten().filter(|p| !p.contains(['=', '.'])).map(|p| (p.split(':').next().unwrap_or(p).trim().to_string(), String::new(), true))).collect();
    }
    let Some(at) = f.code.makes.iter().find(|m| m.0 == of).map(|m| m.1.clone()) else { return vec![] };
    let head = &t[at];
    let Some(open) = head.find('(') else { return vec![] };
    let Some(all) = within(&head[open..]) else { return vec![] };
    let all = all.trim();
    let (pattern, kind) = if all.starts_with('{') {
        let p = within(all).unwrap_or_default();
        (p, all.get(p.len() + 2..).unwrap_or_default().trim_start().trim_start_matches(':').trim())
    } else {
        ("", all.split_once(':').map_or("", |p| p.1.trim()))
    };
    // `const Hero: FC<Props> = ({ title }) => …`
    let kind = if kind.is_empty() { head[..open].split_once('<').map_or("", |k| k.1.split('>').next().unwrap_or_default()) } else { kind };
    let (mut has, mut out): (Vec<&str>, Vec<_>) = (vec![], vec![]);
    for p in parts(pattern) {
        has.push(p.split(['=', ':']).next().unwrap_or(p).trim());
        if p.contains('=') {
            out.push(has.pop().unwrap_or_default().to_string())
        }
    }
    let body = if kind.starts_with('{') { within(kind) } else { kinds(kind.split(|c: char| !letter(c)).next().unwrap_or_default()) };
    match body {
        // One with a value of its own needs none.
        Some(b) => read(b).into_iter().map(|(n, k, needed)| { let own = out.contains(&n); (n, k, needed && !own) }).collect(),
        None => has.into_iter().filter(|n| !n.starts_with('.') && *n != "className").map(|n| (n.to_string(), String::new(), kind.is_empty())).collect(),
    }
}

fn uses<'a>(files: &'a Files, u: &Unit) -> Vec<(&'a str, usize)> {
    let mut all = vec![];
    for (g, f) in files.all.iter().filter(|f| f.1.page() || f.1.jsx()) {
        all.extend(f.code.all.iter().enumerate().filter(|n| n.1.made() && files.unit(g, &n.1.name).as_ref() == Some(u)).map(|n| (g.as_str(), n.0)))
    }
    all
}
/// The code of one more use of a component in a file, and what else that file has to say for it.
pub fn placed(files: &Files, file: &str, part: &str) -> Result<(String, Vec<Splice>), Cannot> {
    let u = unit(part).filter(|u| files.all.contains_key(&u.0)).ok_or(Cannot::Unknown)?;
    // It would be in itself, with no end.
    if u.0 == file || files.reaches(&u.0, file) {
        return Err(Cannot::Kind);
    }
    let f = files.all.get(file).ok_or(Cannot::Unknown)?;
    let mut uses = uses(files, &u);
    if f.sort != Sort::Astro {
        uses.retain(|(g, n)| !files.all[*g].code.all[*n].attrs.iter().any(wakes))
    }
    let (code, needs) = recipe(files, &u, &uses).ok_or(Cannot::Kind)?;
    if !f.page() && !f.jsx() || !together(files, file, f, &u.0) {
        return Err(Cannot::Kind);
    }
    let mut new = vec![];
    for n in needs {
        let same = |i: &super::markup::Import| {
            let from = &f.text[i.from.clone()];
            i.of == n.of && if n.ours { files.meant(file, from).as_ref() == Some(&n.from) } else { *from == n.from }
        };
        match f.code.imports.iter().find(|i| i.name == n.name) {
            Some(i) if same(i) || files.draws(file, &n.name).is_some_and(|d| d.0 == n.from) => {}
            // The name is that of something else here.
            Some(_) => return Err(Cannot::Kind),
            None if f.code.makes.iter().any(|m| m.0 == n.name) => return Err(Cannot::Kind),
            None => new.push(n),
        }
    }
    Ok((code, if new.is_empty() { vec![] } else { vec![told(files, file, f, &new)?] }))
}
/// Whether what one file makes can be drawn by another: a page of Astro holds pieces of any tool, a piece only holds
/// those of its own.
fn together(files: &Files, file: &str, f: &File, part: &str) -> bool {
    let Some(p) = files.all.get(part) else { return false };
    if f.sort == Sort::Astro {
        return true;
    }
    if p.page() || f.page() {
        return p.sort == f.sort;
    }
    // React, Preact and Solid are written alike. A site that has several keeps them in folders of their own.
    let config = files.all.iter().filter(|(n, _)| n.rsplit('/').next().is_some_and(|n| n.starts_with("astro.config."))).flat_map(|(_, c)| c.code.imports.iter().map(|i| &c.text[i.from.clone()]));
    let folder = |n: &str| n.rsplit_once('/').map(|n| n.0.to_string());
    config.filter(|i| ["@astrojs/react", "@astrojs/preact", "@astrojs/solid-js"].contains(i)).count() < 2 || folder(file) == folder(part)
}
/// How a file asks for another of the project, as it already does.
fn address(files: &Files, file: &str, f: &File, to: &str) -> String {
    let bare = [".tsx", ".ts", ".jsx", ".js"].iter().find_map(|e| to.strip_suffix(e)).unwrap_or(to);
    let bare = bare.strip_suffix("/index").unwrap_or(bare);
    let near = f.code.imports.iter().any(|i| f.text[i.from.clone()].starts_with('.') && files.ours(&f.text[i.from.clone()]));
    let short = files.short.iter().filter(|s| !s.0.is_empty() && s.0.len() < 6).find_map(|(k, v)| {
        let folder = v.trim_end_matches('/');
        let rest = if folder.is_empty() || folder == "." { Some(bare) } else { bare.strip_prefix(folder).and_then(|r| r.strip_prefix('/')) }?;
        Some(format!("{k}{rest}"))
    });
    let uses = |s: &String| files.short.iter().any(|(k, _)| !k.is_empty() && s.starts_with(k.as_str()) && files.all.values().any(|g| g.code.imports.iter().any(|i| g.text[i.from.clone()].starts_with(k.as_str()))));
    if let Some(s) = short.filter(|s| !near || uses(s)) {
        return s;
    }
    let (from, to): (Vec<&str>, Vec<&str>) = (file.split('/').collect(), bare.split('/').collect());
    let from = &from[..from.len() - 1];
    let same = from.iter().zip(&to[..to.len() - 1]).take_while(|(a, b)| a == b).count();
    let up = "../".repeat(from.len() - same);
    format!("{}{}", if up.is_empty() { "./" } else { &up }, to[same..].join("/"))
}
fn told(files: &Files, file: &str, f: &File, new: &[Need]) -> Result<Splice, Cannot> {
    let t = &f.text;
    let last = f.code.imports.iter().map(|i| i.from.end).max();
    // As the file writes them.
    let quote = f.code.imports.first().map_or('"', |i| if t[..i.from.start].ends_with('\'') { '\'' } else { '"' });
    let ends = last.is_some_and(|e| t[e + 1..].starts_with(';')) || last.is_none() && f.sort != Sort::Jsx;
    let line = |n: &Need| {
        let from = if n.ours { address(files, file, f, &n.from) } else { n.from.clone() };
        let what = match n.of.as_str() {
            "default" => n.name.clone(),
            "*" => format!("* as {}", n.name),
            of if of == n.name => format!("{{ {of} }}"),
            of => format!("{{ {of} as {} }}", n.name),
        };
        format!("import {what} from {quote}{from}{quote}{}", if ends { ";" } else { "" })
    };
    let all: Vec<String> = new.iter().map(line).collect();
    if let Some(e) = last {
        let at = e + t[e..].find('\n').unwrap_or(t.len() - e);
        let start = t[..e].rfind("import").map_or(0, |i| t[..i].rfind('\n').map_or(0, |n| n + 1));
        let lead = &t[start..start + t[start..].len() - t[start..].trim_start_matches([' ', '\t']).len()];
        return Ok((at..at, all.iter().map(|l| format!("\n{lead}{l}")).collect()));
    }
    let lines = |lead: &str| all.iter().map(|l| format!("{lead}{l}\n")).collect::<String>();
    match f.sort {
        Sort::Astro if !f.code.front.is_empty() => {
            let at = f.code.front.start + t[f.code.front.start..].find('\n').map_or(0, |i| i + 1);
            Ok((at..at, lines("")))
        }
        Sort::Astro => Ok((0..0, format!("---\n{}---\n\n", lines("")))),
        Sort::Vue | Sort::Svelte => match f.code.all.iter().find(|n| n.name == "script" && (f.sort == Sort::Svelte || n.attr("setup").is_some())) {
            Some(s) => Ok((s.inner.start..s.inner.start, format!("\n{}", lines(if f.sort == Sort::Svelte { lead(f).1 } else { "" }).trim_end()))),
            // The other way Vue has to say what a file uses is a list of them.
            None if f.sort == Sort::Vue && f.code.all.iter().any(|n| n.name == "script") => Err(Cannot::Kind),
            None => Ok((0..0, format!("<script{}>\n{}</script>\n\n", if f.sort == Sort::Vue { " setup" } else { "" }, lines(if f.sort == Sort::Svelte { "\t" } else { "" })))),
        },
        _ => {
            // `"use client"` stays first.
            let at = if t.starts_with(['"', '\'']) { t.find('\n').map_or(0, |i| i + 1) } else { 0 };
            Ok((at..at, format!("{}{}\n", if at > 0 { "\n" } else { "" }, lines(""))))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::change::{On, Site};
    use super::super::files::spliced;
    use super::super::seen::Seen;
    use super::*;
    use crate::model::{Side, What};

    fn files(tool: &str, all: &[(&str, &str)]) -> Files {
        Files { all: all.iter().map(|(n, t)| (n.to_string(), File::read(n, t.to_string()).unwrap())).collect(), tool: tool.into(), short: vec![("@/".into(), "src/".into())], ..Files::default() }
    }
    fn after(f: &Files, file: &str, near: &str, part: &str) -> Result<String, Cannot> {
        let c = &f.all[file].code;
        let at = c.at(c.all.iter().position(|n| n.name == near).unwrap());
        let e = Site { files: f, seen: &Seen::default() }.change(file, On::Piece(&at), &What::Place { part: part.into(), side: Side::After }, &|_, _| Err(Cannot::Value))?;
        Ok(spliced(&f.all[file].text, e.into_values().next().unwrap()).unwrap())
    }
    const HERO: &str = "type Props = { title: string; text?: string; tone: \"dark\" | \"light\"; onClose: () => void }\nexport function Hero({ title, text, tone, onClose }: Props) {\n  return <section><h1>{title}</h1></section>\n}\n";

    #[test]
    fn a_component_is_put_with_words_for_what_it_needs() {
        let page = "\"use client\"\nimport { Card } from \"@/components/card\"\n\nexport default function Page() {\n  return (\n    <main>\n      <Card title=\"One\" />\n    </main>\n  )\n}\n";
        let card = "export const Card = ({ title }: { title: string }) => <div>{title}</div>\n";
        let f = files("next", &[("src/app/page.tsx", page), ("src/components/card.tsx", card), ("src/components/sections/Hero.tsx", HERO)]);
        let all: Vec<_> = components(&f).into_iter().map(|c| (c.name, c.folder, c.uses)).collect();
        assert_eq!(all, [("Card".to_string(), "components".to_string(), 1), ("Hero".into(), "sections".into(), 0)]);
        let new = after(&f, "src/app/page.tsx", "Card", "src/components/sections/Hero.tsx#Hero").unwrap();
        assert!(new.contains("card\"\nimport { Hero } from \"@/components/sections/Hero\"\n"), "{new}");
        assert!(new.contains("      <Card title=\"One\" />\n      <Hero title=\"Title\" tone=\"dark\" onClose={() => {}} />\n"), "{new}");
        // It is already known there, and used: it comes as it is used.
        let new = after(&f, "src/app/page.tsx", "Card", "src/components/card.tsx#Card").unwrap();
        assert_eq!((new.matches("import").count(), new.matches("<Card title=\"One\" />").count()), (1, 2));
        // One in itself has no end.
        assert!(after(&f, "src/components/card.tsx", "div", "src/components/card.tsx#Card").is_err());
    }
    #[test]
    fn a_piece_only_holds_those_of_its_own_tool() {
        let config = "import react from '@astrojs/react';\nimport preact from '@astrojs/preact';\nexport default {};\n";
        let vue = "<template>\n  <p>One</p>\n</template>\n";
        let f = files("astro", &[("astro.config.mjs", config), ("src/pages/index.astro", "<main><p>One</p></main>\n"), ("src/preact/Quote.jsx", "export const Quote = () => <p>One</p>\n"), ("src/react/Hero.tsx", "export const Hero = () => <p>One</p>\n"), ("src/react/Badge.tsx", "export const Badge = () => <b>One</b>\n"), ("src/vue/Team.vue", vue)]);
        let can = |file: &str| placed(&f, file, "src/react/Badge.tsx#Badge").is_ok();
        assert_eq!(["src/pages/index.astro", "src/react/Hero.tsx", "src/preact/Quote.jsx", "src/vue/Team.vue"].map(can), [true, true, false, false]);
        // What wakes it in a page goes with it, and not in another piece.
        let page = "---\nimport { Badge } from '../react/Badge';\n---\n<main><Badge client:load /></main>\n";
        let f = files("astro", &[("src/pages/index.astro", page), ("src/react/Hero.tsx", "export const Hero = () => <p>One</p>\n"), ("src/react/Badge.tsx", "export const Badge = () => <b>One</b>\n")]);
        let code = |file: &str| placed(&f, file, "src/react/Badge.tsx#Badge").unwrap().0;
        assert_eq!([code("src/pages/index.astro"), code("src/react/Hero.tsx")], ["<Badge client:load />", "<Badge />"]);
    }
    #[test]
    fn each_language_says_what_its_file_uses() {
        let f = files("astro", &[("src/pages/index.astro", "<main>\n  <p>Hi</p>\n</main>\n"), ("src/components/PlanCard.astro", "---\ninterface Props {\n  name: string;\n  price: number;\n  best?: boolean;\n}\nconst { name, price } = Astro.props;\n---\n<div>{name}<slot /></div>\n")]);
        let new = after(&f, "src/pages/index.astro", "p", "src/components/PlanCard.astro#").unwrap();
        assert_eq!(new, "---\nimport PlanCard from \"@/components/PlanCard.astro\";\n---\n\n<main>\n  <p>Hi</p>\n  <PlanCard name=\"Name\" price={1}>Plan card</PlanCard>\n</main>\n");
        let f = files("vite", &[("src/App.vue", "<script setup>\nimport a from './a'\n</script>\n<template>\n  <main>\n    <p>Hi</p>\n  </main>\n</template>\n"), ("src/components/plan-card.vue", "<script setup>\ndefineProps({ name: String, price: { type: Number, required: true }, best: Boolean })\n</script>\n<template><div>{{ name }}</div></template>\n")]);
        let new = after(&f, "src/App.vue", "p", "src/components/plan-card.vue#");
        let at = |t: &str| new.as_ref().unwrap().contains(t);
        assert!(at("<PlanCard name=\"Name\" :price=\"1\" />") && at("import PlanCard from './components/plan-card.vue'") || at("import PlanCard from '@/components/plan-card.vue'"), "{new:?}");
        let f = files("vite", &[("src/App.svelte", "<main>\n\t<p>Hi</p>\n</main>\n"), ("src/lib/Tag.svelte", "<script>\n\tlet { label, children } = $props();\n</script>\n<b>{label}{@render children()}</b>\n")]);
        let new = after(&f, "src/App.svelte", "p", "src/lib/Tag.svelte#").unwrap();
        assert_eq!(new, "<script>\n\timport Tag from \"@/lib/Tag.svelte\";\n</script>\n\n<main>\n\t<p>Hi</p>\n\t<Tag label=\"Label\">Tag</Tag>\n</main>\n");
    }
    #[test]
    #[ignore = "wants a project: KALKA_SITE=folder"]
    fn those_of_a_real_project() {
        let f = Files::read(std::path::Path::new(&std::env::var("KALKA_SITE").unwrap())).unwrap();
        for c in components(&f) {
            let u = unit(&c.id).unwrap();
            println!("{} [{}] {} {:?}", c.name, c.folder, c.uses, recipe(&f, &u, &uses(&f, &u)).map(|r| r.0))
        }
    }
}
