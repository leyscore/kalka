// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The files a site is made of, each read once, and how one finds another: by its import, by the address it answers.
use super::down::{Entry, yaml};
use super::markup::{Code, Kind, Lang, Node, Quote, Said, Val};
use std::collections::{BTreeMap, BTreeSet};
use std::ops::Range;
use std::path::Path;

/// What a file is called among the items of a site.
pub const ITEM: &str = "file:";
/// Never read, nor copied: what a tool makes, or gets from elsewhere.
pub const LEFT: &[&str] = &["node_modules", ".git", "dist", "build", "out", ".astro", ".next", ".vercel", ".netlify", ".output", ".cache", ".turbo", ".svelte-kit", "coverage"];
/// A file of code heavier than this was not written by hand.
const HEAVY: u64 = 2 << 20;
const MANY: usize = 20_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Sort {
    Astro,
    Jsx,
    Vue,
    Svelte,
    /// Code that shows nothing by itself, and data.
    Plain,
    /// A content, with its fields and its words.
    Entry,
    Yaml,
    Style,
}
#[derive(Clone, Debug)]
pub struct File {
    pub sort: Sort,
    pub text: String,
    pub code: Code,
    pub entry: Entry,
    /// Its sheets without the lines `//` leaves out, each letter still at its place: a sheet of CSS has none of them.
    lines: Option<String>,
}
impl File {
    pub fn read(name: &str, text: String) -> Option<File> {
        let sort = match name.rsplit('.').next()? {
            "astro" => Sort::Astro,
            "tsx" | "jsx" => Sort::Jsx,
            "vue" => Sort::Vue,
            "svelte" => Sort::Svelte,
            "ts" | "js" | "mjs" | "mts" | "json" => Sort::Plain,
            "md" | "mdx" | "markdown" => Sort::Entry,
            "yaml" | "yml" => Sort::Yaml,
            "css" | "scss" | "less" => Sort::Style,
            _ => return None,
        };
        let (mut code, mut entry) = (Code::read("", Lang::Plain), Entry::default());
        match sort {
            Sort::Astro => code = Code::read(&text, Lang::Astro),
            // `.js` holds elements too in a project of React.
            Sort::Jsx => code = Code::read(&text, Lang::Jsx),
            Sort::Vue => code = Code::read(&text, Lang::Vue),
            Sort::Svelte => code = Code::read(&text, Lang::Svelte),
            Sort::Plain => code = Code::read(&text, if name.ends_with(".js") { Lang::Jsx } else { Lang::Plain }),
            Sort::Entry => entry = Entry::read(&text, name.ends_with(".mdx")),
            Sort::Yaml => entry.said = yaml(&text, 0),
            Sort::Style => {}
        }
        let odd = |t: &str| matches!(t, "scss" | "less");
        let lines = if sort == Sort::Style {
            (!name.ends_with(".css")).then(|| unlined(&text, 0..text.len()))
        } else {
            let of = |n: &&Node| n.name == "style" && matches!(n.attr("lang").map(|a| &a.value), Some(Val::Words(at)) if odd(&text[at.clone()]));
            let all: Vec<_> = code.all.iter().filter(of).map(|n| n.inner.clone()).collect();
            (!all.is_empty()).then(|| all.into_iter().fold(text.clone(), |t, at| unlined(&t, at)))
        };
        Some(File { sort, text, code, entry, lines })
    }
    /// Whether the file is one component, written as a page is: the others hold several, as values of their code.
    pub fn page(&self) -> bool {
        matches!(self.sort, Sort::Astro | Sort::Vue | Sort::Svelte)
    }
    pub fn jsx(&self) -> bool {
        matches!(self.sort, Sort::Jsx | Sort::Plain)
    }
    /// Solid says what others say, but the names of its styles are those of a sheet.
    pub fn solid(&self) -> bool {
        self.jsx() && self.code.imports.iter().any(|i| self.text[i.from.clone()].starts_with("solid-js"))
    }
    /// How its elements call their classes.
    pub fn word(&self) -> &'static str {
        let has = |k: &str| self.code.all.iter().any(|n| n.attr(k).is_some());
        if !self.jsx() || !has("className") && (has("class") || self.solid()) { "class" } else { "className" }
    }
    /// The text to read its rules in.
    pub fn sheet(&self) -> &str {
        self.lines.as_deref().unwrap_or(&self.text)
    }
    pub fn said(&self) -> impl Iterator<Item = &Said> {
        self.code.said.iter().chain(&self.entry.said)
    }
    /// What an element of it says, as HTML: what the code works out stays between braces. Nothing when it holds more
    /// than words and their marks.
    pub fn words(&self, n: usize) -> Option<String> {
        self.reads(&self.code.all[n].below)
    }
    pub(super) fn reads(&self, these: &[usize]) -> Option<String> {
        let mut out = String::new();
        for i in these {
            let c = &self.code.all[*i];
            match c.kind {
                // A brace alone is a word for Vue.
                Kind::Words if self.sort == Sort::Vue => out += &self.text[c.inner.clone()].replace('{', "&#123;").replace('}', "&#125;"),
                Kind::Words => out += &self.text[c.inner.clone()],
                Kind::Code => {
                    let inside = self.text[c.inner.clone()].trim();
                    if !c.below.is_empty() || inside.starts_with("/*") && inside.ends_with("*/") {
                        return None;
                    }
                    match literal(inside) {
                        Some(t) => out += &escaped(&t),
                        None => out += &self.text[c.all()],
                    }
                }
                Kind::Element => {
                    if !INLINE.contains(&c.name.as_str()) {
                        return None;
                    }
                    if c.name == "br" {
                        out += "<br>";
                        continue;
                    }
                    out += &self.text[c.open.clone()];
                    out += &self.words(*i)?;
                    out += &format!("</{}>", c.name)
                }
            }
        }
        Some(out)
    }
    /// Where the words of an element are and what they are, the pictures before and after them left out.
    pub fn spoken(&self, n: usize) -> Option<(Range<usize>, String)> {
        let all = &self.code.all[n].below;
        // What is put in another place of the component is not said here.
        let aside = |i: &usize| self.code.all[n].made() && self.given(&self.code.all[*i], "slot").is_some_and(|s| !s.is_empty() && s != "default");
        let silent = |i: &usize| {
            let c = &self.code.all[*i];
            if aside(i) {
                return true;
            }
            match c.kind {
                Kind::Words => self.text[c.inner.clone()].trim().is_empty(),
                // A picture the code draws or not says nothing; words it does are left to it.
                Kind::Code => !c.below.is_empty() && !self.speaks(*i) || matches!(literal(self.text[c.inner.clone()].trim()).as_deref().map(str::trim), Some("")),
                Kind::Element => c.name != "br" && self.words(*i).is_none_or(|w| w.trim().is_empty()),
            }
        };
        let a = all.iter().position(|i| !silent(i))?;
        let b = all.iter().rposition(|i| !silent(i))? + 1;
        if all[a..b].iter().any(aside) {
            return None;
        }
        let words = self.reads(&all[a..b])?;
        let span = |i: usize| if self.code.all[i].kind == Kind::Words { self.code.all[i].inner.clone() } else { self.code.all[i].all() };
        let t = &self.text[span(all[a]).start..span(all[b - 1]).end];
        let start = span(all[a]).start + t.len() - t.trim_start().len();
        let at = start..start + t.trim().len();
        // Something is said here, and not only worked out.
        let mut rest = plain_of(&words);
        while let Some((x, y)) = rest.split_once('{').and_then(|(x, y)| Some((x, y.split_once('}')?.1))) {
            rest = format!("{x}{y}")
        }
        rest.contains(char::is_alphanumeric).then(|| (at, words.trim().to_string()))
    }
    /// The value of an attribute, when the code says it whole.
    pub fn given(&self, n: &Node, name: &str) -> Option<String> {
        let a = n.attr(name)?;
        match &a.value {
            Val::Words(at) => Some(crate::plain(&self.text[at.clone()].replace('<', "&lt;"))),
            Val::Code(at) => literal(self.text[at.clone()].trim()),
            Val::Mixed(_) | Val::None => None,
        }
    }
    /// Whether there are words in what some code draws.
    fn speaks(&self, n: usize) -> bool {
        self.code.all[n].below.iter().any(|c| {
            let e = &self.code.all[*c];
            match e.kind {
                Kind::Words => !self.text[e.inner.clone()].trim().is_empty(),
                Kind::Code if e.below.is_empty() => !e.inner.is_empty(),
                _ => e.name == "slot" || self.speaks(*c),
            }
        })
    }
}
pub const INLINE: &[&str] = &["a", "b", "strong", "i", "em", "span", "code", "br", "small", "mark", "u", "s", "sup", "sub", "kbd", "abbr", "time", "q", "cite"];

fn unlined(t: &str, at: Range<usize>) -> String {
    let mut out = t.as_bytes().to_vec();
    let (mut i, mut quote) = (at.start, None);
    while i < at.end {
        match (quote, out[i]) {
            (Some(_), b'\\') => i += 1,
            (Some(q), c) if c == q => quote = None,
            (None, c @ (b'"' | b'\'')) => quote = Some(c),
            (None, b'/') if out.get(i + 1) == Some(&b'*') => i = t[i..at.end].find("*/").map_or(at.end, |e| i + e + 1),
            // `url(//a.b)` and `https://` are addresses.
            (None, b'/') if out.get(i + 1) == Some(&b'/') && !(i > 0 && matches!(out[i - 1], b':' | b'(')) => {
                while i < at.end && out[i] != b'\n' {
                    out[i] = b' ';
                    i += 1
                }
                continue;
            }
            _ => {}
        }
        i += 1
    }
    String::from_utf8(out).unwrap_or_else(|_| t.into())
}
fn plain_of(h: &str) -> String {
    super::down::plain(h)
}
/// `' '`, `"yes"`: words in quotes and nothing else.
pub fn literal(t: &str) -> Option<String> {
    let q = t.chars().next().filter(|q| matches!(q, '\'' | '"' | '`'))?;
    let inside = t.strip_prefix(q)?.strip_suffix(q)?;
    let ends = inside.replace("\\\\", "").replace(&format!("\\{q}"), "").contains(q);
    (!ends && !(q == '`' && inside.contains("${"))).then(|| super::markup::meant(inside))
}
/// Words as an element holds them: nothing of theirs is read as code.
pub fn escaped(t: &str) -> String {
    t.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('{', "&#123;").replace('}', "&#125;")
}
/// How new words go where others are. Nothing when they cannot.
pub fn quoted(q: Quote, new: &str) -> Option<String> {
    let plain = |c: char| new.replace('\\', "\\\\").replace('\n', "\\n").replace(c, &format!("\\{c}"));
    Some(match q {
        Quote::Single => format!("'{}'", plain('\'')),
        Quote::Double => format!("\"{}\"", plain('"')),
        Quote::Back => format!("`{}`", new.replace('\\', "\\\\").replace('`', "\\`").replace("${", "\\${")),
        Quote::Bare | Quote::Block => return None,
    })
}
/// The same in a list of settings, where words may stand without quotes, and `''` is one.
pub fn yamled(q: Quote, new: &str) -> Option<String> {
    match q {
        Quote::Block => None,
        Quote::Single if !new.contains('\n') => Some(format!("'{}'", new.replace('\'', "''"))),
        Quote::Bare => {
            // It would be read as something else than these words.
            let odd = new.is_empty() || new.trim() != new || new.contains([':', '#', '\n', '"', '\'', '[', ']', '{', '}', ',']) || new.starts_with(['-', '?', '&', '*', '!', '|', '>', '%', '@', '`']) || matches!(new.to_ascii_lowercase().as_str(), "null" | "~" | "yes" | "no" | "on" | "off");
            if odd { yamled(Quote::Double, new) } else { Some(new.into()) }
        }
        _ => Some(format!("\"{}\"", new.replace('\\', "\\\\").replace('"', "\\\"").replace('\n', "\\n"))),
    }
}

fn has(about: &serde_json::Value, n: &str) -> bool {
    ["dependencies", "devDependencies"].iter().any(|k| about[k][n].is_string())
}
/// What draws a project, by what it says it is made with.
pub fn tool_of(about: &serde_json::Value) -> &'static str {
    let tool = [("astro", "astro"), ("next", "next"), ("@tanstack/react-start", "start"), ("vite", "vite")].into_iter().find(|t| has(about, t.0)).map(|t| t.1).unwrap_or_default();
    // Without React, there is nothing here to read.
    if tool == "vite" && !has(about, "react") { "" } else { tool }
}

#[derive(Clone, Debug, Default)]
pub struct Files {
    pub all: BTreeMap<String, File>,
    /// `@/` is `src/`.
    pub short: Vec<(String, String)>,
    /// `astro`, `next`, `start`, `vite`: what draws it.
    pub tool: String,
    pub name: String,
    pub tailwind: bool,
    /// The folder of the project the site is in, when it is not the project itself: `client/`.
    pub root: String,
}
impl Files {
    pub fn read(root: &Path) -> std::io::Result<Files> {
        let mut out = Files::default();
        let mut names = vec![];
        walk(root, "", &mut names)?;
        // The page that holds all the others says where the site is.
        let pages = names.iter().filter_map(|n| n.0.strip_suffix("index.html")).filter(|p| p.is_empty() || p.ends_with('/') && !p.contains("public/"));
        let page = pages.min_by_key(|p| p.matches('/').count()).unwrap_or_default().to_string();
        for (n, size) in names {
            if size > HEAVY || n.rsplit('/').next().is_some_and(|f| f.contains("lock.") || f.ends_with(".min.js") || f.ends_with(".min.css")) {
                continue;
            }
            if let Some(f) = std::fs::read(root.join(&n)).ok().and_then(|b| String::from_utf8(b).ok()).and_then(|t| File::read(&n, t)) {
                out.all.insert(n, f);
            }
        }
        let data = |n: &str| out.all.get(n).and_then(|f| crate::loose(&f.text)).unwrap_or_default();
        let about = data("package.json");
        let tool = tool_of(&about).to_string();
        let tailwind = has(&about, "tailwindcss");
        let name = crate::s(&about["name"]);
        let mut short = vec![];
        for n in ["tsconfig.json", "tsconfig.app.json", "jsconfig.json"] {
            let c = data(n);
            let base = crate::s(&c["compilerOptions"]["baseUrl"]);
            for (k, v) in c["compilerOptions"]["paths"].as_object().into_iter().flatten() {
                let to = crate::s(&v[0]);
                short.push((k.trim_end_matches('*').to_string(), clean(&format!("{base}/{}", to.trim_end_matches('*')))))
            }
        }
        // The project's own names for its folders.
        for (k, v) in about["imports"].as_object().into_iter().flatten().filter(|i| i.1.is_string()) {
            short.push((k.trim_end_matches('*').to_string(), clean(crate::s(v).trim_end_matches('*'))))
        }
        out.root = if tool == "vite" { page } else { String::new() };
        (out.tool, out.tailwind, out.name, out.short) = (tool, tailwind, name, short);
        Ok(out)
    }
    /// The file an import in `from` means, when it is one of the project.
    pub fn meant(&self, from: &str, to: &str) -> Option<String> {
        let base = if to.starts_with('.') {
            clean(&format!("{}/{to}", from.rsplit_once('/').map_or("", |f| f.0)))
        } else if let Some((k, v)) = self.short.iter().find(|s| to.starts_with(s.0.as_str()) && !s.0.is_empty()) {
            clean(&format!("{v}/{}", &to[k.len()..]))
        } else if to.starts_with("src/") || to.starts_with("/src/") {
            clean(to)
        } else {
            return None;
        };
        let ends = ["", ".astro", ".tsx", ".ts", ".jsx", ".js", ".json", "/index.astro", "/index.tsx", "/index.ts", "/index.js"];
        ends.iter().map(|e| format!("{base}{e}")).find(|n| self.all.contains_key(n)).or_else(|| base.rsplit('/').next().is_some_and(|l| l.contains('.')).then_some(base))
    }
    /// Where Lovable keeps the pictures of a project: its files only have what points at them, `bread.asset.json`.
    pub fn kept(&self) -> Option<String> {
        let id = self.all.iter().filter(|f| f.0.ends_with(".asset.json")).find_map(|f| f.1.said().find(|s| s.name == "project_id"))?;
        // It goes in the name of a host: nothing but what an id is made of.
        (id.value.len() == 36 && id.value.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')).then(|| format!("id-preview--{}.lovable.app", id.value))
    }
    /// Whether the elements of a file say on a page of the copy that it wrote them. Astro says it itself for its own.
    pub fn marks(&self, name: &str) -> bool {
        match name.rsplit('.').next() {
            Some("tsx" | "jsx" | "vue" | "svelte") => true,
            Some("js") => self.tool != "astro",
            _ => false,
        }
    }
    /// Whether an import asks for something of the project.
    pub fn ours(&self, to: &str) -> bool {
        to.starts_with('.') || to.starts_with("src/") || to.starts_with("/src/") || self.short.iter().any(|s| to.starts_with(s.0.as_str()) && !s.0.is_empty())
    }
    /// What the name of a component means in a file: the file that draws it, and what it calls it.
    pub fn draws(&self, file: &str, name: &str) -> Option<(String, String)> {
        let f = self.all.get(file)?;
        let head = name.split('.').next()?;
        let i = match f.code.imports.iter().find(|i| i.name == head || f.sort == Sort::Vue && head.contains('-') && i.name == super::markup::pascal(head)) {
            Some(i) => i,
            // One of the same file.
            None => return f.code.makes.iter().any(|m| m.0 == name && !f.code.tops(&f.code.drawer(&f.text, name)).is_empty()).then(|| (file.into(), name.into())),
        };
        if f.sort == Sort::Jsx && head != name {
            return None;
        }
        let to = &f.text[i.from.clone()];
        if to == "astro:assets" {
            return Some((format!("{OUT}astro/components/{}.astro", i.of), i.of.clone()));
        }
        let (mut at, mut of) = (self.meant(file, to)?, i.of.clone());
        // A file that only passes on what others have.
        for _ in 0..4 {
            let Some(f) = self.all.get(&at).filter(|f| f.sort == Sort::Plain) else { break };
            let Some((next, name)) = passed(&f.text, &of) else { break };
            (at, of) = (self.meant(&at, &next)?, name)
        }
        Some((at, of))
    }
    /// The same, with the component of that file.
    pub fn unit(&self, file: &str, name: &str) -> Option<Unit> {
        let (to, of) = self.draws(file, name)?;
        let comp = match self.all.get(&to) {
            Some(f) if !f.page() => f.code.drawer(&f.text, &of),
            _ => String::new(),
        };
        Some((to, comp))
    }
    /// Whether it is an element of the page whose name the code chooses: `const { as: Tag = 'h2' } = Astro.props`.
    pub fn chosen(&self, f: &File, n: &Node) -> bool {
        f.sort == Sort::Astro && n.kind == Kind::Element && n.name.starts_with(char::is_uppercase) && n.name.chars().all(char::is_alphanumeric) && n.name != "Fragment" && !f.code.imports.iter().any(|i| i.name == n.name)
    }
    /// What an element of React is on the page, when it is the tool's own: a `Link` is an `a`.
    pub fn tag<'a>(&self, f: &'a File, n: &'a Node) -> &'a str {
        if f.sort != Sort::Jsx && f.sort != Sort::Plain || !n.made() {
            return &n.name;
        }
        if let Some(("motion" | "m", t)) = n.name.split_once('.') {
            return t;
        }
        let Some(i) = f.code.imports.iter().find(|i| i.name == n.name) else { return &n.name };
        match (&f.text[i.from.clone()], i.of.as_str()) {
            ("next/link", _) | ("react-router-dom" | "react-router" | "@tanstack/react-router" | "wouter", "Link" | "NavLink") => "a",
            ("next/image", _) => "img",
            _ => &n.name,
        }
    }
    /// The pages, with the address each answers: `/blog/[slug]`.
    pub fn pages(&self) -> Vec<(String, String)> {
        if self.tool == "start" || self.tool == "vite" {
            let mut all: Vec<(String, String)> = super::routes::routes(self).into_iter().filter(|r| r.page).map(|r| (r.file, r.address)).collect();
            all.dedup();
            return all;
        }
        self.all
            .iter()
            .filter_map(|(n, f)| {
                let route = if self.tool == "next" {
                    let r = n.strip_prefix("src/").unwrap_or(n).strip_prefix("app/")?;
                    let r = r.rsplit_once("page.").filter(|x| x.0.is_empty() || x.0.ends_with('/')).map(|x| x.0)?;
                    // `(marketing)` is only for those who write it.
                    r.split('/').filter(|p| !(p.starts_with('(') && p.ends_with(')'))).collect::<Vec<_>>().join("/")
                } else {
                    let r = n.strip_prefix("src/pages/")?;
                    if !matches!(f.sort, Sort::Astro | Sort::Entry | Sort::Jsx) || r.split('/').any(|p| p.starts_with('_')) {
                        return None;
                    }
                    let r = r.rsplit_once('.')?.0;
                    if r == "index" { String::new() } else { r.strip_suffix("/index").unwrap_or(r).into() }
                };
                Some((n.clone(), format!("/{}", route.trim_matches('/'))))
            })
            .collect()
    }
    /// The file that draws an address, its route as the site writes it, and what stands for the names in it.
    pub fn route_at(&self, address: &str) -> Option<(String, String, Vec<String>)> {
        let path = address.split(['?', '#']).next()?.trim_matches('/').trim_end_matches(".html");
        let parts: Vec<&str> = path.split('/').filter(|p| !p.is_empty()).collect();
        // Those that say it whole come first, then those with the most of it.
        self.pages().into_iter().filter_map(|(n, r)| matched(&r, &parts).map(|(rank, given)| (rank, n, r, given))).max_by_key(|m| m.0).map(|m| (m.1, m.2, m.3))
    }
    /// What makes a page: what is around it, then the page itself.
    pub fn drawing(&self, page: &str, address: &str) -> Vec<Unit> {
        if self.all.get(page).is_none_or(|f| f.sort != Sort::Jsx) || self.tool == "astro" { vec![(page.into(), String::new())] } else { super::routes::drawing(self, page, address) }
    }
    /// The files each one asks for.
    fn uses(&self) -> BTreeMap<&str, Vec<String>> {
        let one = |(n, f): (&'_ String, &File)| {
            let mut all: Vec<String> = f.code.imports.iter().filter_map(|i| self.meant(n, &f.text[i.from.clone()])).collect();
            all.extend(f.entry.said.iter().filter(|s| s.name == "layout").filter_map(|s| self.meant(n, &s.value)));
            all.sort();
            all.dedup();
            all
        };
        self.all.iter().map(|(n, f)| (n.as_str(), one((n, f)))).collect()
    }
    /// Whether a page shows a file.
    pub fn reaches(&self, page: &str, file: &str) -> bool {
        let pages: BTreeSet<String> = self.apart();
        followed(&self.uses(), self.starts(page), &pages).contains(file)
    }
    /// The files whose elements say that a page is there: its own, or the nearest it shows when it only names another
    /// (`export default Lab`).
    pub fn signs(&self, page: &str) -> Vec<String> {
        let uses = self.uses();
        let (mut now, mut seen) = (vec![page.to_string()], BTreeSet::new());
        while !now.is_empty() {
            let own: Vec<String> = now.iter().filter(|n| self.all.get(*n).is_some_and(|f| f.code.all.len() > 1)).cloned().collect();
            if !own.is_empty() {
                return own;
            }
            seen.extend(now.iter().cloned());
            let next: BTreeSet<String> = now.iter().filter_map(|n| uses.get(n.as_str())).flatten().filter(|n| !seen.contains(*n)).cloned().collect();
            now = next.into_iter().collect()
        }
        vec![]
    }
    fn starts(&self, page: &str) -> Vec<String> {
        let address = self.pages().into_iter().find(|p| p.0 == page).map(|p| p.1).unwrap_or_default();
        self.drawing(page, &address).into_iter().map(|u| u.0).chain([page.to_string()]).collect()
    }
    /// The pages, when one file names all of them: naming one is not showing it.
    fn apart(&self) -> BTreeSet<String> {
        if self.tool == "vite" { self.pages().into_iter().map(|p| p.0).collect() } else { BTreeSet::new() }
    }
    /// A sheet of the whole site that is on each page this file is on.
    pub fn sheet_with(&self, file: &str) -> Option<String> {
        let (uses, apart) = (self.uses(), self.apart());
        let pages: Vec<BTreeSet<String>> = self.pages().into_iter().map(|(p, a)| followed(&uses, self.drawing(&p, &a).into_iter().map(|u| u.0).chain([p]).collect(), &apart)).collect();
        let mine: Vec<&BTreeSet<String>> = pages.iter().filter(|p| p.contains(file)).collect();
        let sheets = self.all.iter().filter(|(n, f)| f.sort == Sort::Style && !n.contains(".module.")).map(|f| f.0);
        let all = sheets.filter(|s| !mine.is_empty() && mine.iter().all(|p| p.contains(*s)));
        // The one the most pages have is the one of the site.
        all.max_by_key(|s| (pages.iter().filter(|p| p.contains(*s)).count(), std::cmp::Reverse(s.len()))).cloned()
    }
    /// How many pages show each file; `drawn` is how many contents a page is drawn for.
    pub fn touches(&self, drawn: &BTreeMap<String, usize>) -> BTreeMap<String, usize> {
        let uses = self.uses();
        let mut out = BTreeMap::new();
        let apart = self.apart();
        for (p, a) in self.pages() {
            let count = drawn.get(&p).copied().unwrap_or(1);
            let starts = self.drawing(&p, &a).into_iter().map(|u| u.0).chain([p]).collect();
            for n in followed(&uses, starts, &apart) {
                *out.entry(n).or_insert(0) += count
            }
        }
        out
    }
}
/// Before the name of a file that is not of the project.
pub const OUT: &str = "node_modules/";

/// A component: its file, and its name there when the file has several.
pub type Unit = (String, String);

fn followed(uses: &BTreeMap<&str, Vec<String>>, mut next: Vec<String>, apart: &BTreeSet<String>) -> BTreeSet<String> {
    let mut seen = BTreeSet::new();
    while let Some(n) = next.pop() {
        if seen.insert(n.clone()) {
            next.extend(uses.get(n.as_str()).into_iter().flatten().filter(|n| !apart.contains(*n)).cloned())
        }
    }
    seen
}
fn matched(route: &str, parts: &[&str]) -> Option<((bool, usize, usize), Vec<String>)> {
    let route: Vec<&str> = route.split('/').filter(|p| !p.is_empty()).collect();
    let (mut given, mut same) = (vec![], 0);
    for (i, r) in route.iter().enumerate() {
        if r.starts_with("[...") || r.starts_with("[[...") {
            given.push(parts.get(i..)?.join("/"));
            return Some(((false, same, 0), given));
        }
        let p = parts.get(i)?;
        if r.starts_with('[') && r.ends_with(']') {
            given.push(p.to_string())
        } else if r == p {
            same += 1
        } else {
            return None;
        }
    }
    (route.len() == parts.len()).then_some(((given.is_empty(), same, 1), given))
}
/// `export { default as Card } from './Card.astro'`, `export * from './cards'`.
fn passed(text: &str, name: &str) -> Option<(String, String)> {
    for l in text.split("export").skip(1) {
        let l = l.split(';').next()?.trim_start();
        let Some((what, from)) = l.split_once("from") else { continue };
        let q = from.trim_start();
        let Some(to) = q.get(1..).and_then(|r| r.split(['\'', '"']).next()).filter(|_| q.starts_with(['\'', '"'])) else { continue };
        if what.trim() == "*" {
            continue;
        }
        let Some(names) = what.trim().strip_prefix('{').and_then(|w| w.trim_end().strip_suffix('}')) else { continue };
        for one in names.split(',') {
            let (of, called) = one.trim().split_once(" as ").unwrap_or((one.trim(), one.trim()));
            if called.trim() == name {
                return Some((to.into(), of.trim().into()));
            }
        }
    }
    None
}
/// `a/./b/../c` is `a/c`.
pub fn clean(p: &str) -> String {
    let mut out: Vec<&str> = vec![];
    for s in p.split('/') {
        match s {
            "" | "." => {}
            ".." => {
                out.pop();
            }
            s => out.push(s),
        }
    }
    out.join("/")
}
/// Every file with its size, what tools make left out. Links are not followed: they may lead out of the project.
pub fn walk(root: &Path, at: &str, out: &mut Vec<(String, u64)>) -> std::io::Result<()> {
    let mut all: Vec<_> = std::fs::read_dir(root.join(at))?.flatten().collect();
    all.sort_by_key(|e| e.file_name());
    for e in all {
        let Some(name) = e.file_name().to_str().map(String::from) else { continue };
        let Ok(t) = e.file_type() else { continue };
        let path = if at.is_empty() { name.clone() } else { format!("{at}/{name}") };
        if t.is_dir() {
            // A page can be about a build, among those someone wrote.
            let written = at.split('/').any(|p| matches!(p, "src" | "public" | "app")) && !name.starts_with('.') && name != "node_modules";
            if written || !LEFT.contains(&name.as_str()) {
                walk(root, &path, out)?
            }
        } else if t.is_file() && out.len() < MANY && !name.ends_with(".kalka") {
            out.push((path, e.metadata().map_or(0, |m| m.len())))
        }
    }
    Ok(())
}
/// The offset of a line and a column that count from 1, in letters as JavaScript counts them.
pub fn offset(text: &str, line: usize, column: usize) -> Option<usize> {
    let start = if line <= 1 { 0 } else { text.match_indices('\n').nth(line - 2)?.0 + 1 };
    let mut left = column.checked_sub(1)?;
    for (i, c) in text[start..].char_indices() {
        if left == 0 {
            return Some(start + i);
        }
        left = left.checked_sub(c.len_utf16())?
    }
    (left == 0).then_some(text.len())
}
pub fn spliced(text: &str, mut edits: Vec<(Range<usize>, String)>) -> Option<String> {
    edits.sort_by_key(|e| (e.0.start, e.0.end));
    let (mut out, mut at) = (String::with_capacity(text.len()), 0);
    for (r, new) in edits {
        // Two edits of the same place: neither is sure.
        if r.start < at {
            return None;
        }
        out += text.get(at..r.start)?;
        out += &new;
        at = r.end
    }
    Some(out + text.get(at..)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn some(all: &[(&str, &str)]) -> Files {
        Files { all: all.iter().map(|(n, t)| (n.to_string(), File::read(n, t.to_string()).unwrap())).collect(), tool: "astro".into(), short: vec![("@/".into(), "src".into())], ..Files::default() }
    }
    #[test]
    fn an_address_finds_its_page() {
        let f = some(&[("src/pages/index.astro", ""), ("src/pages/about.md", ""), ("src/pages/blog/index.astro", ""), ("src/pages/blog/[slug].astro", ""), ("src/pages/blog/new.astro", ""), ("src/pages/[...all].astro", ""), ("src/pages/_no.astro", ""), ("src/pages/feed.xml.js", "")]);
        for (a, n, g) in [("/", "index.astro", vec![]), ("/about/", "about.md", vec![]), ("/blog", "blog/index.astro", vec![]), ("/blog/hi?x=1", "blog/[slug].astro", vec!["hi"]), ("/blog/new/", "blog/new.astro", vec![]), ("/x/y", "[...all].astro", vec!["x/y"])] {
            assert_eq!(f.route_at(a).map(|r| (r.0, r.2)), Some((format!("src/pages/{n}"), g.into_iter().map(String::from).collect())), "{a}")
        }
    }
    #[test]
    fn an_import_finds_its_file() {
        let f = some(&[("src/a/x.astro", "---\nimport { Card } from '@/ui';\nimport B from '../ui/B';\nimport { Image } from 'astro:assets';\n---"), ("src/ui/index.ts", "export { default as Card, type K } from './Card.astro';"), ("src/ui/Card.astro", ""), ("src/ui/B.tsx", "")]);
        assert_eq!(f.draws("src/a/x.astro", "Card"), Some(("src/ui/Card.astro".into(), "default".into())));
        assert_eq!(f.draws("src/a/x.astro", "B").unwrap().0, "src/ui/B.tsx");
        assert_eq!(f.draws("src/a/x.astro", "Image").unwrap().0, "node_modules/astro/components/Image.astro");
        assert_eq!(f.draws("src/a/x.astro", "C"), None);
    }
    #[test]
    fn a_page_that_only_names_another_is_told_by_it() {
        let f = some(&[("src/pages/Lab.jsx", "import Lab from '@/lab/Lab';\nexport default Lab;"), ("src/lab/Lab.jsx", "export default function Lab() { return <main><p>a</p></main> }"), ("src/pages/Own.jsx", "import Lab from '@/lab/Lab';\nexport default function Own() { return <main><Lab/></main> }"), ("src/pages/none.js", "import x from 'x'")]);
        assert_eq!((f.signs("src/pages/Lab.jsx"), f.signs("src/pages/Own.jsx"), f.signs("src/pages/none.js")), (vec!["src/lab/Lab.jsx".to_string()], vec!["src/pages/Own.jsx".to_string()], vec![]));
    }
    #[test]
    fn new_words_are_written_as_the_others() {
        assert_eq!(quoted(Quote::Single, "It's\n").as_deref(), Some("'It\\'s\\n'"));
        assert_eq!(quoted(Quote::Back, "`${a}`").as_deref(), Some("`\\`\\${a}\\``"));
        for (q, new, to) in [(Quote::Bare, "Soft", "Soft"), (Quote::Bare, "A: b", "\"A: b\""), (Quote::Bare, "no", "\"no\""), (Quote::Single, "It's", "'It''s'"), (Quote::Double, "\"a\"", "\"\\\"a\\\"\"")] {
            assert_eq!(yamled(q, new).as_deref(), Some(to));
            assert_eq!(yaml(&format!("k: {to}"), 0)[0].value, new)
        }
        assert_eq!((literal("' '").as_deref(), literal("'a' + 'b'"), literal("`${a}`")), (Some(" "), None, None));
        assert_eq!((offset("é🚀\nab", 2, 2), offset("🚀a", 1, 3), offset("a", 1, 9)), (Some(8), Some(4), None));
    }
}
