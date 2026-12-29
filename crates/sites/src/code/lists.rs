// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The contents a site keeps in files, by list: the folder of each, what each entry answers to, and what a new one is
//! made of.
use super::down::plain;
use super::files::{Files, Sort, clean, spliced, yamled};
use super::markup::Quote;
use std::collections::BTreeSet;

#[derive(Clone, Debug, PartialEq)]
pub struct Entry {
    pub file: String,
    /// What stands for it in the address of its page.
    pub slug: String,
}
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Shelf {
    pub name: String,
    pub folder: String,
    pub entries: Vec<Entry>,
    /// The file that draws the page of each, and its route.
    pub page: Option<(String, Route)>,
}
/// `/blog/[...slug]`.
#[derive(Clone, Debug, PartialEq)]
pub struct Route(pub String);
impl Route {
    pub fn to(&self, slug: &str) -> String {
        self.0.split('/').map(|p| if p.starts_with('[') { slug } else { p }).collect::<Vec<_>>().join("/")
    }
}

/// As the tool names an entry after its file.
pub fn slug(name: &str) -> String {
    let mut out = String::new();
    for c in name.to_lowercase().chars() {
        match c {
            ' ' => out.push('-'),
            c if c.is_alphanumeric() || matches!(c, '-' | '_') => out.push(c),
            _ => {}
        }
    }
    out
}
fn inside(folder: &str, file: &str) -> Option<String> {
    let r = file.strip_prefix(folder)?.strip_prefix('/')?;
    Some(r.rsplit_once('.').map_or(r, |x| x.0).into())
}
pub fn slug_of(shelf: &Shelf, file: &str) -> String {
    let r = inside(&shelf.folder, file).unwrap_or_default();
    let all: Vec<String> = r.split('/').map(slug).collect();
    let all = all.join("/");
    all.strip_suffix("/index").map(String::from).unwrap_or(all)
}
/// The words between this place and the end of the parenthesis it is in.
fn call(t: &str) -> &str {
    let (mut deep, mut quote) = (0usize, None);
    for (i, c) in t.char_indices() {
        match (quote, c) {
            (Some(q), c) if c == q => quote = None,
            (Some(_), _) => {}
            (None, '\'' | '"' | '`') => quote = Some(c),
            (None, '(' | '{' | '[') => deep += 1,
            (None, ')' | '}' | ']') => match deep.checked_sub(1) {
                Some(d) => deep = d,
                None => return &t[..i],
            },
            _ => {}
        }
    }
    t
}
fn word_before(t: &str) -> &str {
    let t = t.trim_end().trim_end_matches(['=', ':']).trim_end();
    let from = t.rfind(|c: char| !(c.is_alphanumeric() || matches!(c, '_' | '$' | '-'))).map_or(0, |i| i + 1);
    &t[from..]
}
fn in_quotes(t: &str) -> Option<&str> {
    let t = t.trim_start();
    let q = t.chars().next().filter(|q| matches!(q, '\'' | '"' | '`'))?;
    t[1..].split(q).next()
}
/// The lists the settings of the contents name, with the folder of each.
fn named(files: &Files) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = vec![];
    for n in ["src/content.config.ts", "src/content.config.js", "src/content.config.mjs", "src/content/config.ts", "src/content/config.js", "src/content/config.mjs"] {
        let Some(f) = files.all.get(n) else { continue };
        // `{ blog, docs: pages }`: the name of the list is not always that of what makes it.
        let given = f.text.find("export const collections").map(|i| &f.text[i..]).and_then(|t| Some(call(&t[t.find('{')? + 1..]))).unwrap_or_default();
        for (i, _) in f.text.match_indices("defineCollection(") {
            let own = word_before(&f.text[..i]);
            let name = given.split(',').filter_map(|p| p.split_once(':')).find(|p| p.1.trim() == own).map_or(own, |p| p.0.trim().trim_matches(['\'', '"']));
            let c = call(&f.text[i + "defineCollection(".len()..]);
            let folder = match c.find("base:").and_then(|b| in_quotes(&c[b + 5..])) {
                Some(b) => clean(b),
                // One file for all of them, or from elsewhere: there is no entry to open.
                None if c.contains("loader:") && !c.contains("glob(") => continue,
                None => format!("src/content/{name}"),
            };
            if !name.is_empty() && name != "defineCollection" {
                out.push((name.into(), folder))
            }
        }
    }
    if out.is_empty() {
        let all: BTreeSet<&str> = files.all.keys().filter_map(|k| k.strip_prefix("src/content/")?.split_once('/').map(|x| x.0)).collect();
        out = all.into_iter().map(|n| (n.to_string(), format!("src/content/{n}"))).collect()
    }
    out
}
pub fn shelves(files: &Files) -> Vec<Shelf> {
    let pages = files.pages();
    let mut out = vec![];
    for (name, folder) in named(files) {
        let mut shelf = Shelf { name: name.clone(), folder: folder.clone(), ..Shelf::default() };
        for (n, f) in &files.all {
            let data = matches!(f.sort, Sort::Entry | Sort::Yaml) || f.sort == Sort::Plain && n.ends_with(".json");
            if !data || inside(&folder, n).is_none_or(|r| r.split('/').any(|p| p.starts_with('_'))) {
                continue;
            }
            // It can say its own.
            let said = f.said().find(|s| s.name == "slug").map(|s| s.value.clone());
            shelf.entries.push(Entry { file: n.clone(), slug: said.unwrap_or_else(|| slug_of(&shelf, n)) })
        }
        let asks = |t: &str| ["getCollection", "getEntry", "getLiveCollection"].iter().any(|g| t.split(g).skip(1).any(|r| in_quotes(r.trim_start().strip_prefix('(').unwrap_or("")) == Some(&name)));
        // The page of a tag, or a second page of a list, asks for them too: that of one of them draws its words.
        let rank = |file: &str, route: &str| {
            let t = &files.all[file].text;
            let param = route.split('/').find(|p| p.starts_with('[')).unwrap_or("").trim_matches(['[', ']', '.']);
            (t.contains("render(") || t.contains(".render"), matches!(param, "slug" | "id" | "post" | "entry"), std::cmp::Reverse(route.len()))
        };
        shelf.page = pages.iter().filter(|(n, r)| r.matches('[').count() == 1 && asks(&files.all[n].text)).max_by_key(|(n, r)| rank(n, r)).map(|(n, r)| (n.clone(), Route(r.clone())));
        out.push(shelf)
    }
    out
}
fn is_language(p: &str) -> bool {
    let b = p.as_bytes();
    b.len() == 2 && b.iter().all(u8::is_ascii_lowercase) || b.len() == 5 && b[2] == b'-' && b[..2].iter().all(u8::is_ascii_lowercase)
}
impl Shelf {
    pub fn called(&self) -> String {
        let mut c = self.name.chars();
        c.next().map(|f| f.to_uppercase().chain(c).collect()).unwrap_or_default()
    }
    pub fn address(&self, file: &str) -> Option<String> {
        let e = self.entries.iter().find(|e| e.file == file)?;
        Some(self.page.as_ref()?.1.to(&e.slug))
    }
    /// The folder of its language, when the list has one for each.
    fn tongue<'a>(&self, file: &'a str) -> Option<(&'a str, &'a str)> {
        let rest = |f: &'a str| f.strip_prefix(self.folder.as_str())?.strip_prefix('/')?.split_once('/').filter(|x| is_language(x.0));
        let mut all: Vec<&str> = self.entries.iter().filter_map(|e| e.file.strip_prefix(self.folder.as_str())?.strip_prefix('/')?.split_once('/').map(|x| x.0).filter(|l| is_language(l))).collect();
        all.sort();
        all.dedup();
        rest(file).filter(|_| all.len() > 1)
    }
    pub fn language(&self, file: &str) -> String {
        self.tongue(file).map(|t| t.0.to_string()).unwrap_or_default()
    }
    /// The same entry in the other languages.
    pub fn others(&self, file: &str) -> Vec<String> {
        let Some((_, rest)) = self.tongue(file) else { return vec![] };
        self.entries.iter().filter(|e| e.file != file && self.tongue(&e.file).is_some_and(|t| t.1 == rest)).map(|e| e.file.clone()).collect()
    }
    /// A new entry: it has what the last one has, which the site asks for, but its own title and no words yet.
    pub fn fresh(&self, files: &Files, title: &str, today: &str) -> Option<(String, String)> {
        let day = |f: &str| files.all[f].entry.said.iter().find(|s| s.name.to_lowercase().contains("date")).map(|s| s.value.clone()).unwrap_or_default();
        let like = self.entries.iter().map(|e| &e.file).filter(|f| files.all[*f].sort == Sort::Entry).max_by_key(|f| (std::cmp::Reverse(f.matches('/').count()), day(f)))?;
        let f = &files.all[like];
        let mut edits = vec![];
        for s in &f.entry.said {
            let last = s.name.rsplit('.').next().unwrap_or(&s.name).to_lowercase();
            let whole = !s.name.contains('.');
            let new = match last.as_str() {
                "title" | "name" if whole => yamled(if s.quote == Quote::Block { Quote::Double } else { s.quote }, title)?,
                // Another one already answers to it.
                "slug" | "id" | "permalink" if whole => yamled(Quote::Double, &slug(title))?,
                "description" | "excerpt" | "summary" | "subtitle" | "intro" => yamled(Quote::Double, "")?,
                "draft" if whole => "false".into(),
                l if l.contains("date") && s.value.as_bytes().first().is_some_and(u8::is_ascii_digit) || l == "date" => today.into(),
                _ => continue,
            };
            edits.push((s.at.clone(), new))
        }
        let head = &f.text[..f.entry.body];
        let mut text = spliced(head, edits)?.trim_end().to_string();
        if !f.entry.said.iter().any(|s| s.name == "title" || s.name == "name") {
            // Nothing says what it is called but its words.
            text = format!("{text}\n\n# {}", plain(title));
        }
        text = text.trim_start().to_string() + "\n";
        // `import` lines of a page of MDX would be for what is no longer there.
        let folder = like.rsplit_once('/').map(|x| x.0)?;
        let bundled = like.rsplit('/').next().is_some_and(|n| n.starts_with("index."));
        let folder = if bundled { folder.rsplit_once('/').map(|x| x.0)? } else { folder };
        let end = like.rsplit('.').next()?;
        let stem = slug(title).trim_matches('-').to_string();
        let stem = if stem.is_empty() { "new".to_string() } else { stem };
        (1..100).map(|i| if i == 1 { stem.clone() } else { format!("{stem}-{i}") }).map(|s| if bundled { format!("{folder}/{s}/index.{end}") } else { format!("{folder}/{s}.{end}") }).find(|n| !files.all.contains_key(n)).map(|n| (n, text))
    }
}

#[cfg(test)]
mod tests {
    use super::super::files::File;
    use super::*;

    fn some(all: &[(&str, &str)]) -> Files {
        Files { all: all.iter().map(|(n, t)| (n.to_string(), File::read(n, t.to_string()).unwrap())).collect(), tool: "astro".into(), ..Files::default() }
    }
    #[test]
    fn the_lists_are_found_with_the_page_of_each() {
        let f = some(&[
            ("src/content.config.ts", "const posts = defineCollection({ loader: glob({ pattern: '**/*.md', base: './src/data/posts' }) });\nconst team = defineCollection({ loader: file('src/team.json') });\nexport const collections = { blog: posts, team, docs: defineCollection({ schema: z.object({}) }) };"),
            ("src/data/posts/My First Post.md", "---\ntitle: One\ndate: 2026-01-02\ndraft: true\nslug: one\n---\nWords"),
            ("src/data/posts/deep/index.md", "---\ntitle: Two\n---\n"),
            ("src/content/docs/en/a.md", "# A"),
            ("src/content/docs/fr/a.md", "# A"),
            ("src/pages/tags/[tag].astro", "---\nconst p = await getCollection('blog');\n---\n<p>{p.length}</p>"),
            ("src/pages/blog/[...slug].astro", "---\nconst p = await getCollection(\"blog\");\nconst { Content } = await render(p[0]);\n---\n<Content />"),
        ]);
        let all = shelves(&f);
        assert_eq!(all.iter().map(|s| (s.name.as_str(), s.folder.as_str(), s.entries.len())).collect::<Vec<_>>(), [("blog", "src/data/posts", 2), ("docs", "src/content/docs", 2)]);
        assert_eq!(all[0].address("src/data/posts/My First Post.md").as_deref(), Some("/blog/one"));
        assert_eq!(all[0].address("src/data/posts/deep/index.md").as_deref(), Some("/blog/deep"));
        assert_eq!((all[1].language("src/content/docs/en/a.md").as_str(), all[1].others("src/content/docs/en/a.md")), ("en", vec!["src/content/docs/fr/a.md".to_string()]));
        let (n, t) = all[0].fresh(&f, "Été: two", "2026-12-26").unwrap();
        assert_eq!((n.as_str(), t.as_str()), ("src/data/posts/été-two.md", "---\ntitle: \"Été: two\"\ndate: 2026-12-26\ndraft: false\nslug: \"été-two\"\n---\n"));
    }
}
