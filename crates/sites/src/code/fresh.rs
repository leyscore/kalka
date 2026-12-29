// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A new page of a site of code: what its other pages have around them, as the header and the footer, and in the middle
//! an element with nothing in it, for a drawing to go in. Its address is what it is called.
use super::files::{File, Files, Sort, Unit, clean, literal, spliced};
use super::lists::slug;
use super::markup::{Attr, Code, Kind, Node, Val};
use super::routes::{Route, routes};
use std::collections::BTreeSet;

/// A page before it has a name.
#[derive(Clone, Debug, Default)]
struct Shell {
    /// What comes before the empty element, and after it: a line each, as far in as it is.
    before: Vec<String>,
    after: Vec<String>,
    deep: usize,
    imports: BTreeSet<String>,
    /// How much of the site it has, and what it has that is only about the page it comes from.
    chrome: usize,
    odd: usize,
}
/// Where the new title goes in the attributes of a layout.
const TITLE: &str = "\u{1}title\u{1}";

/// Whether the site can have one more page.
pub fn can(files: &Files) -> bool {
    fresh(files, "New page").is_some()
}
/// The files that make a new page, its own first: what they say, whole.
pub fn fresh(files: &Files, title: &str) -> Option<Vec<(String, String)>> {
    let taken: BTreeSet<String> = files.pages().into_iter().map(|p| p.1.to_lowercase()).collect();
    let stem = slug(title).trim_matches('-').to_string();
    let stem = if stem.is_empty() { "new".into() } else { stem };
    let name = (1..100).map(|i| if i == 1 { stem.clone() } else { format!("{stem}-{i}") }).find(|s| !taken.contains(&format!("/{s}")))?;
    match files.tool.as_str() {
        "astro" => astro(files, title, &name),
        "next" => next(files, title, &name),
        "start" => start(files, title, &name),
        "vite" => listed(files, &name),
        _ => None,
    }
}

fn astro(files: &Files, title: &str, name: &str) -> Option<Vec<(String, String)>> {
    let all = files.pages().into_iter().filter(|(_, a)| !a.contains('[') && !matches!(a.as_str(), "/404" | "/500")).filter_map(|(n, _)| Some((shell(files, &(n.clone(), String::new()), "src/pages")?, n)));
    // The one with the most of the site around it, then the least of its own.
    let (s, like) = all.filter(|s| s.0.chrome > 0).max_by_key(|(s, n)| (s.chrome as isize - s.odd as isize, std::cmp::Reverse(n.len())))?;
    let text = &files.all[&like].text;
    let tag = holder(files, &s, &[like.clone()]);
    let mut out = String::new();
    if !s.imports.is_empty() {
        let all: Vec<String> = s.imports.iter().cloned().collect();
        out = format!("---\n{}\n---\n\n", all.join("\n"))
    }
    if text.to_lowercase().contains("<!doctype html") {
        out += "<!doctype html>\n"
    }
    out += &body(&s, &tag, 0);
    Some(vec![(format!("src/pages/{name}.astro"), out.replace(TITLE, &title.replace('&', "&amp;").replace('"', "&quot;").replace('<', "&lt;").replace('{', "&#123;").replace('}', "&#125;")))])
}
fn next(files: &Files, title: &str, name: &str) -> Option<Vec<(String, String)>> {
    let (home, _) = files.pages().into_iter().find(|p| p.1 == "/")?;
    let (folder, last) = home.rsplit_once('/')?;
    let file = format!("{folder}/{name}/{last}");
    let page = component(files, &format!("{folder}/{name}"))?;
    let out = format!("{}export const metadata = {{\n  title: {},\n}}\n\nexport default function {}() {{\n{}}}\n", page.0, quoted(title), called(name), page.1);
    Some(vec![(file, out)])
}
fn start(files: &Files, title: &str, name: &str) -> Option<Vec<(String, String)>> {
    let (home, _) = files.pages().into_iter().find(|p| p.1 == "/")?;
    let (stem, end) = home.rsplit_once('.')?;
    let base = stem.strip_suffix("index")?;
    let folder = base.trim_end_matches(['/', '.']);
    let page = component(files, if base.ends_with('.') { folder.rsplit_once('/')?.0 } else { folder })?;
    // The tool writes this name again by itself when the file moves.
    let id = format!("{}{name}", base.strip_prefix("src/routes/")?.replace('.', "/"));
    let own = called(name);
    let out = format!("import {{ createFileRoute }} from \"@tanstack/react-router\";\n{}export const Route = createFileRoute(\"/{id}\")({{\n  head: () => ({{ meta: [{{ title: {} }}] }}),\n  component: {own},\n}});\n\nfunction {own}() {{\n{}}}\n", page.0, quoted(title), page.1);
    Some(vec![(format!("{base}{name}.{end}"), out)])
}
/// A project that keeps the list of its pages in its code: the new one is written after one that is there.
fn listed(files: &Files, name: &str) -> Option<Vec<(String, String)>> {
    let own = called(name);
    let all: Vec<Route> = routes(files).into_iter().filter(|r| r.page).collect();
    let home = all.iter().find(|r| r.address == "/")?;
    let (list, at, text, like) = files.all.iter().filter(|f| f.1.sort == Sort::Jsx).flat_map(|(n, f)| lines(files, n, f, &all, home, name, &own)).min_by_key(|l| l.2.len())?;
    let folder = like.file.rsplit_once('/')?.0;
    let f = &files.all[&list];
    let end = like.file.rsplit('.').next()?;
    // Beside the others, called as they are: `AboutPage`, or `about-page`.
    let last = like.file.rsplit('/').next()?;
    let file = (1..9).map(|i| if i == 1 { String::new() } else { i.to_string() }).map(|i| format!("{folder}/{}{i}.{end}", if last.starts_with(char::is_uppercase) { own.clone() } else { name.into() })).find(|n| !files.all.contains_key(n))?;
    let page = component(files, folder)?;
    let mut edits = vec![(at..at, text)];
    // As this file calls the other page.
    let i = f.code.imports.iter().find(|i| files.meant(&list, &f.text[i.from.clone()]).as_deref() == Some(&like.file))?;
    let (from, stem) = (&f.text[i.from.clone()], file.rsplit('/').next()?.rsplit_once('.')?.0);
    let to = format!("{}/{stem}{}", from.rsplit_once('/')?.0, from.rsplit_once('.').filter(|x| files.all.contains_key(&like.file) && x.1 == end).map_or(String::new(), |x| format!(".{}", x.1)));
    let line = |i: usize| f.text[..i].rfind('\n').map_or(0, |i| i + 1);
    let last = f.code.imports.iter().filter(|i| { let t = &f.text[line(i.from.start)..]; t.starts_with("import") || t.starts_with('}') }).map(|i| i.from.end).max().unwrap_or(0);
    let after = f.text[last..].find('\n').map_or(f.text.len(), |i| last + i + 1);
    let sign = f.text[..i.from.start].chars().next_back().filter(|c| matches!(c, '"' | '\'')).unwrap_or('"');
    let ends = if f.text[last..after].contains(';') { ";" } else { "" };
    edits.push((after..after, format!("import {own} from {sign}{to}{sign}{ends}\n")));
    let new = format!("{}export default function {own}() {{\n{}}}\n", page.0, page.1);
    Some(vec![(file, new), (list, spliced(&f.text, edits)?)])
}
/// The places of a list where the new page can go, with what is written there and the page it follows.
fn lines(files: &Files, n: &str, f: &File, all: &[Route], home: &Route, name: &str, own: &str) -> Vec<(String, usize, String, Route)> {
    let near = |unit: &Unit| all.iter().find(|r| r.of == *unit && r.around == home.around && r.address.matches('/').count() == 1 && !r.address.contains('[')).cloned();
    let one = |at: std::ops::Range<usize>, path: std::ops::Range<usize>, is_row: bool| {
        let t = &f.text[at.clone()];
        let word = |c: char| c.is_alphanumeric() || matches!(c, '_' | '$');
        let mut made = t.split(|c: char| !word(c)).filter(|w| w.starts_with(char::is_uppercase) && *w != "Route");
        let comp = made.next()?;
        if made.any(|w| w != comp) {
            return None;
        }
        let like = near(&files.unit(n, comp)?)?;
        let said = &f.text[path.clone()];
        // Where this list puts it is where it is meant to be.
        if like.address != format!("/{}", said.trim_start_matches('/')) || said.contains(['*', ':']) {
            return None;
        }
        let put = format!("{}{name}", if said.starts_with('/') { "/" } else { "" });
        let path = path.start - at.start..path.end - at.start;
        let (a, b) = (&t[..path.start], &t[path.end..]);
        let new = format!("{}{put}{}", swapped(a, comp, own), swapped(b, comp, own));
        let line = f.text[..at.start].rfind('\n').map_or(0, |i| i + 1);
        let lead = Some(&f.text[line..at.start]).filter(|l| l.trim().is_empty());
        let gap = lead.map_or(" ".to_string(), |l| format!("\n{l}"));
        Some((n.to_string(), at.end, format!("{}{gap}{new}", if is_row { "," } else { "" }), like))
    };
    let tags = f.code.all.iter().filter(|e| e.kind == Kind::Element && e.name == "Route").filter_map(|e| match &e.attr("path")?.value {
        Val::Words(p) => one(e.all(), p.clone(), false),
        _ => None,
    });
    let rows = f.code.rows.iter().filter_map(|r| {
        let p = f.code.said.iter().find(|s| s.name.strip_prefix(r.0.as_str()) == Some(".path"))?;
        one(r.1.clone(), p.at.start + 1..p.at.end - 1, true)
    });
    tags.chain(rows).collect()
}
/// Another name for a component, where it is one.
fn swapped(t: &str, from: &str, to: &str) -> String {
    let word = |c: char| c.is_alphanumeric() || matches!(c, '_' | '$');
    let (mut out, mut at) = (String::new(), 0);
    for (i, _) in t.match_indices(from) {
        if !t[..i].ends_with(word) && !t[i + from.len()..].starts_with(word) {
            out += &t[at..i];
            out += to;
            at = i + from.len()
        }
    }
    out + &t[at..]
}
/// What a component of React calls, and what it gives back: with the header and the footer when most pages have their
/// own.
fn component(files: &Files, folder: &str) -> Option<(String, String)> {
    let pages: Vec<(String, String)> = files.pages().into_iter().filter(|p| !p.1.contains('[')).collect();
    let mut all: Vec<Shell> = pages.iter().filter_map(|(n, a)| shell(files, files.drawing(n, a).last()?, folder)).filter(|s| s.chrome > 0).collect();
    let shell = if all.len() * 2 > pages.len() {
        all.sort_by_key(|s| (std::cmp::Reverse(s.chrome), s.odd));
        all.remove(0)
    } else {
        Shell::default()
    };
    let around: Vec<String> = pages.iter().find(|p| p.1 == "/").map(|(n, a)| files.drawing(n, a)).into_iter().flatten().map(|u| u.0).filter(|f| pages.iter().all(|p| p.0 != *f)).collect();
    let tag = holder(files, &shell, &around);
    let imports: String = shell.imports.iter().map(|i| format!("{i}\n")).collect();
    let gap = if imports.is_empty() { "" } else { "\n" };
    Some((format!("{imports}{gap}"), format!("  return (\n{}  );\n", body(&shell, &tag, 2))))
}
fn body(s: &Shell, tag: &str, deep: usize) -> String {
    let line = |l: &String| if l.is_empty() { "\n".to_string() } else { format!("{}{l}\n", "  ".repeat(deep)) };
    let mut out: String = s.before.iter().map(line).collect();
    out += &format!("{}{tag}\n", "  ".repeat(deep + s.deep));
    out + &s.after.iter().map(line).collect::<String>()
}
/// The empty element: a page has one `main`, and a rule for all of them would hold the drawing in.
fn holder(files: &Files, s: &Shell, around: &[String]) -> String {
    let has = |n: &str| files.all.get(n).is_some_and(|f| f.code.all.iter().any(|e| e.name == "main"));
    let layouts = around.iter().flat_map(|n| {
        let f = files.all.get(n);
        f.into_iter().flat_map(move |f| f.code.elements(0).into_iter().filter_map(move |e| files.unit(n, &f.code.all[e].name)))
    });
    let made = layouts.filter(|u| s.before.iter().any(|b| b.contains(u.0.rsplit('/').next().unwrap_or_default().split('.').next().unwrap_or_default()))).any(|u| has(&u.0));
    let react = files.tool != "astro";
    if made || react && around.iter().any(|n| has(n)) {
        return "<div></div>".into();
    }
    let ruled = files.all.values().filter(|f| f.sort == Sort::Style).any(|f| {
        let rules = super::css::rules(f.sheet(), 0..f.text.len());
        rules.iter().any(|r| r.of.iter().any(|s| s.trim() == "main"))
    });
    // The page it is made like can say so in its head.
    let ruled = ruled || s.before.iter().any(|b| b.trim_start().starts_with("main") && b.contains('{'));
    if ruled { "<div role=\"main\"></div>".into() } else { "<main></main>".into() }
}
/// The element of a page a drawing goes in, while nothing is there.
pub fn empty(files: &Files, name: &str) -> Option<usize> {
    let f = files.all.get(name)?;
    if !files.pages().iter().any(|p| p.0 == name) {
        return None;
    }
    let is = |e: &Node| match e.name.as_str() {
        "main" => true,
        "div" => e.attrs.iter().all(|a| a.name == "role" && matches!(&a.value, Val::Words(w) if f.text[w.clone()] == *"main")),
        _ => false,
    };
    let none = |e: &Node| e.below.iter().all(|c| f.code.all[*c].kind == Kind::Words && f.text[f.code.all[*c].inner.clone()].trim().is_empty());
    let way = |mut n: usize| {
        let mut all = vec![];
        while n != 0 {
            all.push(n);
            n = f.code.holder(n)
        }
        all
    };
    let n = f.code.all.iter().position(|e| e.kind == Kind::Element && !e.many && !e.maybe && is(e) && none(e) && e.end > e.open.end)?;
    // An empty box beside the words of a page is one of its own, as a line or a gap.
    let up = way(n);
    let alone = || (1..f.code.all.len()).filter(|e| f.code.all[*e].kind == Kind::Element && !up.contains(e)).all(|e| way(e).iter().any(|e| matches!(f.code.all[*e].name.as_str(), "head" | "style" | "script") || chrome(&f.code, &f.code.all[*e])));
    (f.code.all[n].name == "main" || alone()).then_some(n)
}

fn quoted(t: &str) -> String {
    serde_json::to_string(t).unwrap_or_default()
}
/// `summer-menu` is `SummerMenuPage`.
fn called(name: &str) -> String {
    let all: String = name.split(['-', '_']).filter_map(|w| Some(w.chars().next()?.to_uppercase().chain(w.chars().skip(1)).collect::<String>())).collect();
    format!("{}{all}Page", if all.starts_with(|c: char| c.is_numeric()) { "The" } else { "" })
}
/// What an address of `file` is called from another folder.
fn from(files: &Files, file: &str, folder: &str, to: &str) -> String {
    let own = file.rsplit_once('/').map_or("", |f| f.0);
    if !to.starts_with('.') || own == folder {
        return to.into();
    }
    let whole = clean(&format!("{own}/{to}"));
    if let Some((k, v)) = files.short.iter().find(|s| !s.1.is_empty() && !s.0.is_empty() && whole.starts_with(&format!("{}/", s.1.trim_end_matches('/')))) {
        return format!("{k}{}", whole[v.trim_end_matches('/').len()..].trim_start_matches('/'));
    }
    let (a, b): (Vec<&str>, Vec<&str>) = (folder.split('/').collect(), whole.split('/').collect());
    let same = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    let ups = "../".repeat(a.len() - same);
    format!("{}{}", if ups.is_empty() { "./" } else { &ups }, b[same..].join("/"))
}

/// The words some code gives a meaning to: `site.name` only needs `site`.
fn needs(code: &str) -> Vec<String> {
    let (mut out, mut word, mut quote, mut before) = (vec![], String::new(), None, ' ');
    for c in code.chars().chain([' ']) {
        if let Some(q) = quote {
            if c == q {
                quote = None
            }
            continue;
        }
        if c.is_alphanumeric() || matches!(c, '_' | '$') {
            word.push(c);
            continue;
        }
        if !word.is_empty() {
            if before != '.' && !word.starts_with(|c: char| c.is_ascii_digit()) && !matches!(word.as_str(), "true" | "false" | "null" | "undefined") {
                out.push(std::mem::take(&mut word))
            }
            word.clear();
            before = ' '
        }
        match c {
            '"' | '\'' => quote = Some(c),
            // What is in a template is not looked at: it is left.
            '`' => out.push("`".into()),
            c if !c.is_whitespace() => before = c,
            _ => {}
        }
    }
    out
}
struct Taken<'a> {
    files: &'a Files,
    file: &'a str,
    f: &'a File,
    folder: &'a str,
    out: Shell,
}
impl Taken<'_> {
    /// Whether some code only says what the file asks others for; they are then asked for here too.
    fn known(&self, code: &str) -> Option<Vec<String>> {
        // What Astro itself says is the same on every page, but for what is given to this one.
        if self.f.sort == Sort::Astro && ["Astro.generator", "Astro.site", "Astro.url"].contains(&code.trim()) {
            return Some(vec![]);
        }
        needs(code).into_iter().map(|w| if self.f.code.imports.iter().any(|i| i.name == w) { Some(w) } else { None }).collect()
    }
    fn ask(&mut self, names: &[String]) {
        for i in self.f.code.imports.iter().filter(|i| names.contains(&i.name)) {
            let to = from(self.files, self.file, self.folder, &self.f.text[i.from.clone()]);
            let what = match i.of.as_str() {
                "default" => i.name.clone(),
                "*" => format!("* as {}", i.name),
                of if of == i.name => format!("{{ {of} }}"),
                of => format!("{{ {of} as {} }}", i.name),
            };
            self.out.imports.insert(format!("import {what} from '{to}';"));
        }
    }
    /// An attribute as it is on the new page, if it is worth anything there.
    fn attribute(&mut self, n: &Node, a: &Attr) -> Option<String> {
        let whole = self.f.text[a.all.clone()].trim().to_string();
        if n.made() {
            match a.name.to_lowercase().as_str() {
                "title" | "pagetitle" | "description" => return Some(format!("{}=\"{TITLE}\"", a.name)),
                // What is said of the other page.
                l if ["image", "img", "photo", "cover", "date", "author", "canonical", "slug", "path", "url", "tags", "active", "current", "heading", "subtitle"].iter().any(|k| l.contains(k)) => {
                    self.out.odd += 1;
                    return None;
                }
                _ => {}
            }
        }
        let names = match &a.value {
            Val::Code(at) if literal(self.f.text[at.clone()].trim()).is_some() => vec![],
            Val::Code(at) | Val::Mixed(at) => match self.known(&self.f.text[at.clone()]) {
                Some(n) => n,
                None => {
                    self.out.odd += 1;
                    return None;
                }
            },
            _ if a.name == "..." => return None,
            _ => vec![],
        };
        self.ask(&names);
        Some(whole)
    }
    fn open(&mut self, n: usize) -> Option<String> {
        let f = self.f;
        let node = &f.code.all[n];
        if node.made() {
            let head = node.name.split('.').next()?.to_string();
            if !self.f.code.imports.iter().any(|i| i.name == head) {
                return None;
            }
            self.ask(&[head])
        }
        let attrs: Vec<String> = node.attrs.iter().filter_map(|a| self.attribute(node, a)).collect();
        Some(attrs.iter().fold(node.name.clone(), |t, a| format!("{t} {a}")))
    }
    /// A piece of the site, whole, when nothing in it is about the other page.
    fn whole(&mut self, n: usize) -> Option<Vec<String>> {
        let f = self.f;
        let node = &f.code.all[n];
        let was = self.out.clone();
        let open = self.open(n)?;
        if node.below.is_empty() && self.f.text[node.inner.clone()].trim().is_empty() {
            return Some(vec![if node.end > node.open.end { format!("<{open}></{}>", node.name) } else { format!("<{open} />") }]);
        }
        let mut names = vec![];
        for e in self.under(n) {
            let e = &self.f.code.all[e];
            let codes = e.attrs.iter().filter_map(|a| match &a.value { Val::Code(at) | Val::Mixed(at) => Some(at.clone()), _ => None }).chain((e.kind == Kind::Code).then(|| e.inner.clone()));
            let made = e.made().then(|| e.name.split('.').next().unwrap_or_default().to_string());
            let all: Option<Vec<Vec<String>>> = codes.map(|c| self.known(&self.f.text[c])).chain(made.map(|m| self.known(&m))).collect();
            let Some(all) = all.filter(|_| !e.attrs.iter().any(|a| a.name == "...")) else {
                self.out = was;
                return None;
            };
            names.extend(all.into_iter().flatten())
        }
        self.ask(&names);
        let inner = self.f.text[node.inner.clone()].trim_matches('\n').trim_end();
        let lead = inner.lines().filter(|l| !l.trim().is_empty()).map(|l| l.len() - l.trim_start().len()).min().unwrap_or(0);
        let mut out = vec![format!("<{open}>")];
        out.extend(inner.lines().map(|l| if l.trim().is_empty() { String::new() } else { format!("  {}", l.get(lead..).unwrap_or(l)) }));
        out.push(format!("</{}>", node.name));
        Some(out)
    }
    fn under(&self, n: usize) -> Vec<usize> {
        let e = &self.f.code.all[n];
        e.below.iter().chain(&e.given).flat_map(|c| [*c].into_iter().chain(self.under(*c))).collect()
    }
    /// What a page says of itself to those who look for it.
    fn head(&mut self, n: usize) -> Vec<String> {
        let f = self.f;
        let mut out = vec!["<head>".to_string()];
        let mut titled = false;
        for c in f.code.elements(n) {
            let e = &f.code.all[c];
            let own = ["name", "property"].iter().any(|k| self.f.given(e, k).is_some_and(|v| v == "description" || v.starts_with("og:") || v.starts_with("twitter:")));
            if e.name == "style" {
                // The rules of the page itself stay with it.
                let t = &f.text[e.inner.clone()];
                if e.attr("is:global").is_none() && !["html", "body", ":root"].iter().any(|k| t.contains(k)) {
                    continue;
                }
            }
            titled |= e.name == "title" || e.made();
            if e.name == "title" {
                out.push(format!("  <title>{TITLE}</title>"))
            } else if !own && !e.maybe && !e.many && self.f.given(e, "rel").as_deref() != Some("canonical")
                && let Some(all) = self.whole(c) {
                    out.extend(all.into_iter().map(|l| format!("  {l}")))
                }
        }
        if !titled {
            out.push(format!("  <title>{TITLE}</title>"))
        }
        out.push("</head>".into());
        out
    }
    /// The elements side by side in one, on the way to the empty one.
    fn level(&mut self, all: &[usize], way: &[usize], deep: usize) -> Option<()> {
        let f = self.f;
        let code = &f.code;
        let mut met = false;
        let after = |s: &mut Shell, met: bool, lines: Vec<String>| {
            let lines: Vec<String> = lines.into_iter().map(|l| if l.is_empty() { l } else { format!("{}{l}", "  ".repeat(deep)) }).collect();
            if met { s.after.extend(lines) } else { s.before.extend(lines) }
        };
        for c in all {
            let e = &code.all[*c];
            if way.first() == Some(c) {
                met = true;
                self.down(way, deep)?;
                continue;
            }
            // A page with no `main`: its own words are what is between the header and the footer.
            let met = met || way.is_empty() && e.name.to_lowercase().contains("footer");
            if e.many || e.maybe || e.kind != Kind::Element {
                continue;
            }
            if e.name == "head" {
                let lines = self.head(*c);
                self.out.chrome += 1;
                after(&mut self.out, met, lines)
            } else if chrome(code, e)
                && let Some(lines) = self.whole(*c) {
                    self.out.chrome += 1;
                    after(&mut self.out, met, lines)
                }
        }
        if way.is_empty() {
            self.out.deep = deep
        }
        Some(())
    }
    fn down(&mut self, way: &[usize], deep: usize) -> Option<()> {
        let n = way[0];
        let f = self.f;
        let e = &f.code.all[n];
        if e.name == "main" && way.len() == 1 {
            self.out.deep = deep;
            return Some(());
        }
        let below = self.f.code.elements(n);
        let needed = e.made() || matches!(e.name.as_str(), "html" | "body") || below.iter().any(|c| way.get(1) != Some(c) && chrome(&f.code, &f.code.all[*c]));
        // A box that only held the words of that page.
        if !needed {
            return self.level(&below, &way[1..], deep);
        }
        let open = if e.name.is_empty() { String::new() } else { self.open(n)? };
        if e.made() {
            self.out.chrome += self.files.unit(self.file, &e.name).and_then(|u| {
                let code = &self.files.all.get(&u.0)?.code;
                Some(code.all.iter().filter(|e| e.name == "head" || chrome(code, e)).count())
            }).unwrap_or(0).max(1)
        }
        let tab = "  ".repeat(deep);
        self.out.before.push(format!("{tab}<{open}>"));
        // What a layout holds is only the page.
        let below = if e.made() && way.len() == 1 { vec![] } else { below };
        self.level(&below, &way[1..], deep + 1)?;
        self.out.after.push(format!("{tab}</{}>", e.name));
        Some(())
    }
}
/// Whether an element is of the site, and not of one page.
fn chrome(code: &Code, e: &Node) -> bool {
    if matches!(e.name.as_str(), "header" | "footer" | "nav") {
        // One that says the title of the page is not that of the site.
        fn title(code: &Code, e: &Node) -> bool {
            e.below.iter().any(|c| code.all[*c].name == "h1" || title(code, &code.all[*c]))
        }
        return e.name != "header" || !title(code, e);
    }
    let n = e.name.to_lowercase();
    e.made() && ["header", "footer", "navbar", "navigation", "topbar", "announcement"].iter().any(|k| n.contains(k)) && !["page", "section", "hero", "card", "article", "blog", "post"].iter().any(|k| n.starts_with(k)) || e.made() && matches!(n.as_str(), "nav" | "menu" | "head" | "basehead" | "sitenav" | "mainnav")
}
/// What a page has around it, without what is in it.
fn shell(files: &Files, unit: &Unit, folder: &str) -> Option<Shell> {
    let f = files.all.get(&unit.0)?;
    if !matches!(f.sort, Sort::Astro | Sort::Jsx) {
        return None;
    }
    let tops: Vec<usize> = f.code.tops(&unit.1).into_iter().filter(|n| f.code.all[*n].kind == Kind::Element && !matches!(f.code.all[*n].name.as_str(), "style" | "script")).collect();
    let mut t = Taken { files, file: &unit.0, f, folder, out: Shell::default() };
    let main = f.code.all.iter().position(|e| e.name == "main").filter(|m| {
        let mut at = *m;
        loop {
            let e = &f.code.all[at];
            if e.many || e.maybe {
                return false;
            }
            if e.up == 0 {
                return tops.contains(&at);
            }
            at = f.code.holder(at)
        }
    });
    let mut way = vec![];
    match (main, &tops[..]) {
        (Some(m), _) => {
            let mut at = m;
            while at != 0 {
                way.push(at);
                at = f.code.holder(at)
            }
            way.reverse()
        }
        (None, [one]) => {
            way.push(*one);
            way.extend(f.code.elements(*one).into_iter().find(|c| f.code.all[*c].name == "body"))
        }
        (None, _) => {}
    }
    // One that gives back this or that has no single way.
    if f.jsx() && tops.len() != 1 {
        return None;
    }
    t.level(&tops, &way, 0)?;
    Some(t.out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn some(tool: &str, all: &[(&str, &str)]) -> Files {
        Files { all: all.iter().map(|(n, t)| (n.to_string(), File::read(n, t.to_string()).unwrap())).collect(), tool: tool.into(), short: vec![("@/".into(), "src".into())], ..Files::default() }
    }
    /// `KALKA_FRESH=<folder>,…`: what a new page of these projects would say.
    #[test]
    fn a_page_of_the_projects_of_someone() {
        for p in std::env::var("KALKA_FRESH").unwrap_or_default().split(',').filter(|p| !p.is_empty()) {
            println!("==== {p}");
            for (n, t) in fresh(&Files::read(std::path::Path::new(p)).unwrap(), "Summer menu").unwrap_or_default() {
                println!("---- {n}\n{t}")
            }
        }
    }
}
