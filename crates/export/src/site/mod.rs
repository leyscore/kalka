// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The artboards of a page as a web site: its pages, the parts they repeat, what is around all of them, where
//! links lead. It names no tool: `astro`, `react`, `shopify` and `wordpress` each write it their way.
mod act;
mod astro;
mod launch;
mod parts;
mod plan;
mod play;
mod react;
mod shopify;
mod wordpress;

pub use launch::{Card, ICON, Launch, SHARED, origin};
pub use plan::{DRAWN, Planned, pages_of, roots_of};
pub(crate) use plan::{Board, boards, web};

use crate::look::Paper;
use crate::tree::{Given, Node, Say, Tag, Use};
use crate::{Failed, File, Read, Root, html};
use kalka_doc::{Doc, Id};

pub struct Site {
    pub name: String,
    /// The language it is in, or its words seem to be in, as `lang` says it.
    pub lang: String,
    /// Where it will be: `https://example.com`.
    pub address: Option<String>,
    /// Whether `icon.png` is among its files.
    pub icon: bool,
    /// What every page has in its head: the fonts of other sites, mostly.
    pub head: Vec<String>,
    pub css: String,
    pub fonts: String,
    /// The families it asks for and does not bring: the document has no file of them.
    pub absent: Vec<String>,
    /// Images and fonts, by the address the pages and the sheet give them, without its first `/`.
    pub files: Vec<File>,
    pub pages: Vec<Page>,
    pub parts: Vec<Part>,
    pub frame: Option<Frame>,
    /// What its controls and windows need to work, when it has some.
    pub script: Option<String>,
}
pub struct Page {
    pub name: String,
    /// What a tab and search results call it, when someone said it.
    pub title: String,
    pub description: String,
    /// The picture of the links to it, among the site's files.
    pub image: Option<String>,
    /// Its address, without its first `/`: none for the first page.
    pub route: String,
    /// What is in its body: inside the site's frame when there is one.
    pub body: Vec<Node>,
    /// The class the frame has around it.
    pub class: String,
}
/// Markup used several times, with properties for what differs.
pub struct Part {
    /// `PriceCard`.
    pub name: String,
    pub props: Vec<Prop>,
    pub body: Node,
}
#[derive(Clone, Debug, PartialEq)]
pub struct Prop {
    /// `title`.
    pub name: String,
    /// Elements rather than a text.
    pub is_slot: bool,
    /// The attribute it is the value of, `""` when it is a text to read, and of which element.
    pub attr: String,
    pub tag: String,
}
/// What is the same around every page: their box, with what comes first and last in it.
pub struct Frame {
    /// Its class is each page's own.
    pub tag: Tag,
    pub before: Vec<Node>,
    pub after: Vec<Node>,
}

/// The folder a site of this name goes in: the name its package has.
pub fn folder_name(name: &str) -> String {
    let s = crate::markup::slug(name);
    if s.is_empty() { "site".into() } else { s }
}

impl Site {
    /// The site that artboards of one page make. `url` gives the address of a page from its route.
    pub fn of(d: &Doc, roots: &[Root], read: Read, l: &Launch, url: &dyn Fn(&str) -> String) -> Result<Site, Failed> {
        let mut boards = plan::boards(d, roots);
        let windows = act::windows(d, &mut boards);
        let Some(page) = boards.first().and_then(|b| d.page_of(b.root.id)) else {
            return Err(Failed("Draw a frame first: each large frame becomes a page of the site."));
        };
        let pages_of = |b: &plan::Board| std::iter::once(b.root).chain(b.phone).collect::<Vec<_>>();
        let mut written: Vec<Root> = boards.iter().flat_map(pages_of).collect();
        let shown = written.len();
        written.extend(windows.iter().map(|w| Root { id: w.id, rect: [0.0; 4] }));
        let screens: Vec<Id> = written.iter().map(|r| r.id).collect();
        // Controls are drawn in each of their states on a copy.
        let mut copy = d.apart();
        kalka_parts::watch(&mut copy);
        act::wake(&mut copy, &screens);
        let mut web = plan::web(&copy, &boards, &screens, url);
        web.windows = screens[shown..].iter().copied().collect();
        act::act(&mut copy, &screens, &windows, &mut web);
        let route = |to: Id| boards.iter().find(|b| pages_of(b).iter().any(|r| r.id == to)).map(|b| url(&b.route));
        play::play(&mut copy, &screens, &windows, &route, &mut web);
        let d = &copy;
        let paper = Paper::new(d, read, page, &written);
        let page = &d.pages()[page];
        let made = html::pages(&paper, &written, &web, &page.file, &page.head);
        let mut css = made.css;
        let mut bodies = made.bodies.into_iter();
        let mut pages = vec![];
        for b in &boards {
            let mut body: Vec<Node> = bodies.by_ref().take(1 + b.phone.is_some() as usize).collect();
            if b.phone.is_some() {
                for (n, class) in body.iter_mut().zip(["wide-only", "phone-only"]) {
                    if let Node::Tag(t) = n {
                        let own = t.get("class").map_or("", |c| c.is());
                        t.set("class", &format!("{own} {class}").trim().to_string())
                    }
                }
            }
            pages.push(Page { name: b.name.clone(), title: String::new(), description: String::new(), image: None, route: b.route.clone(), body, class: String::new() })
        }
        if boards.iter().any(|b| b.phone.is_some()) {
            let at = plan::PHONE;
            css.push_str(&format!("@media (max-width: {at}px) {{\n  .wide-only {{\n    display: none !important;\n  }}\n}}\n@media (min-width: {}px) {{\n  .phone-only {{\n    display: none !important;\n  }}\n}}\n", at + 1))
        }
        // Beside pages narrower than the window is their own colour, when all have the same.
        let colors: Vec<_> = boards.iter().map(|b| d.look(b.root.id, "background-color")).collect();
        if boards.iter().all(|b| web.held.contains(&b.root.id)) && !colors[0].is_empty() && colors.iter().all(|c| *c == colors[0]) {
            css.push_str(&format!("body {{\n  background-color: {};\n}}\n", colors[0]))
        }
        let boxes: Vec<Node> = windows.iter().zip(bodies).map(|(w, n)| Node::Tag(Tag { layer: w.id, tag: "dialog".into(), attrs: w.attrs(d).into_iter().map(|(k, v)| (k, Say::Is(v))).collect(), kids: vec![n], lines: true })).collect();
        if !windows.is_empty() {
            css.push_str(act::WINDOWS)
        }
        let parts = parts::find(d, &mut pages);
        let frame = frame_of(&mut pages);
        for (n, p) in pages.iter_mut().enumerate() {
            let around = frame.iter().flat_map(|f| f.before.iter().chain(&f.after));
            let more = opened_in(p.body.iter().chain(around), &boxes, &parts);
            match p.body.as_mut_slice() {
                [Node::Tag(t)] if frame.is_none() && boards[n].phone.is_none() => t.kids.extend(more),
                _ => p.body.extend(more),
            }
        }
        let words = boards.iter().map(|b| d.text_of(b.root.id)).collect::<Vec<_>>().join(" ");
        let mut site = Site { name: l.name.trim().into(), lang: language(&words).into(), address: None, icon: false, head: made.head, css, fonts: made.fonts, absent: made.absent, files: made.files, pages, parts, frame, script: web.works.then(|| act::script(web.plays)) };
        launch::put(&mut site, &boards.iter().map(|b| b.root.id).collect::<Vec<_>>(), l);
        Ok(site)
    }
}

/// What a site is written for.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Target {
    Astro,
    React,
    Shopify,
    WordPress,
}
impl Target {
    pub const ALL: &'static [Target] = &[Target::Astro, Target::React, Target::Shopify, Target::WordPress];
    /// What a command line calls it.
    pub fn id(self) -> &'static str {
        match self {
            Target::Astro => "astro",
            Target::React => "react",
            Target::Shopify => "shopify",
            Target::WordPress => "wordpress",
        }
    }
    /// What people call it, the same in every language.
    pub fn label(self) -> &'static str {
        match self {
            Target::Astro => "Astro",
            Target::React => "React",
            Target::Shopify => "Shopify",
            Target::WordPress => "WordPress",
        }
    }
}
/// Artboards of one page as the files of a web site.
pub fn write_site(d: &Doc, roots: &[Root], read: Read, launch: &Launch, to: Target) -> Result<Vec<File>, Failed> {
    make_site(d, roots, read, launch, to).map(|m| m.0)
}
/// The same, with the fonts it asks for and could not be given.
pub fn make_site(d: &Doc, roots: &[Root], read: Read, launch: &Launch, to: Target) -> Result<(Vec<File>, Vec<String>), Failed> {
    let mut absent = vec![];
    let mut site = |url: &dyn Fn(&str) -> String| {
        let s = Site::of(d, roots, read, launch, url)?;
        absent = s.absent.clone();
        Ok(s)
    };
    let plain = |r: &str| format!("/{r}");
    let files = match to {
        Target::Astro => astro::write(site(&plain)?),
        Target::React => react::write(site(&plain)?),
        Target::Shopify => shopify::write(site(&shopify::url)?),
        Target::WordPress => wordpress::write(site(&wordpress::url)?),
    };
    Ok((files, absent))
}

impl Site {
    /// Its name as those of packages: `my-site`.
    fn package(&self) -> String {
        folder_name(&self.name)
    }
    /// What is said of each page: what a tab shows.
    fn title(&self, p: &Page) -> String {
        if !p.title.is_empty() {
            return p.title.clone();
        }
        title_of(&p.name, &p.route, &self.name)
    }
}
/// The title of a page nobody gave one: its name, then the site's. The first page has the site's alone.
fn title_of(page: &str, route: &str, site: &str) -> String {
    match site {
        "" => page.into(),
        _ if route.is_empty() || page == site => site.into(),
        _ => format!("{page} | {site}"),
    }
}
/// The parts nodes use themselves, in the order of their names.
fn used(nodes: &[Node], parts: &[Part]) -> Vec<usize> {
    fn look(n: &Node, out: &mut Vec<usize>) {
        match n {
            Node::Tag(t) => t.kids.iter().for_each(|k| look(k, out)),
            Node::Use(u) => {
                out.push(u.part);
                u.given.iter().for_each(|g| if let Given::Nodes(n) = g { n.iter().for_each(|k| look(k, out)) })
            }
            _ => {}
        }
    }
    let mut out = vec![];
    nodes.iter().for_each(|n| look(n, &mut out));
    out.sort_by(|a, b| parts[*a].name.cmp(&parts[*b].name));
    out.dedup();
    out
}
/// Nodes with every part written out where it is used, for tools whose people change words where they are.
/// `keep` says which uses stay as they are.
fn spread(n: &Node, parts: &[Part], given: &[Given], keep: &dyn Fn(&Tag) -> bool) -> Vec<Node> {
    let say = |s: &Say| match s {
        Say::Prop(i) => match given.get(*i) {
            Some(Given::Say(s)) => s.clone(),
            _ => s.clone(),
        },
        s => s.clone(),
    };
    let own = |u: &Use| -> Vec<Given> {
        let one = |g: &Given| match g {
            Given::Say(s) => Given::Say(say(s)),
            Given::Nodes(n) => Given::Nodes(n.iter().flat_map(|n| spread(n, parts, given, keep)).collect()),
        };
        u.given.iter().map(one).collect()
    };
    vec![match n {
        Node::Tag(t) => {
            let kept = keep(t);
            let kid = |k: &Node| match k {
                Node::Use(u) if kept => vec![Node::Use(Use { part: u.part, given: own(u) })],
                k => spread(k, parts, given, keep),
            };
            Node::Tag(Tag { layer: t.layer, tag: t.tag.clone(), attrs: t.attrs.iter().map(|(n, v)| (n.clone(), say(v))).collect(), kids: joined(t.kids.iter().flat_map(kid)), lines: t.lines })
        }
        Node::Text(s) => Node::Text(say(s)),
        Node::Raw(_) => n.clone(),
        Node::Use(u) => return spread(&parts[u.part].body, parts, &own(u), keep),
        Node::Slot(i) => match given.get(*i) {
            Some(Given::Nodes(n)) => return n.clone(),
            _ => n.clone(),
        },
    }]
}

/// Nodes without the elements around the words and the letters of a text that move by themselves.
fn joined(nodes: impl Iterator<Item = Node>) -> Vec<Node> {
    fn put(n: Node, out: &mut Vec<Node>) {
        match (n, out.last_mut()) {
            (Node::Tag(t), _) if t.get(html::PIECE).is_some() => t.kids.into_iter().for_each(|k| put(k, out)),
            (Node::Text(Say::Is(s)), Some(Node::Text(Say::Is(all)))) => all.push_str(&s),
            (n, _) => out.push(n),
        }
    }
    let mut out = vec![];
    nodes.for_each(|n| put(n, &mut out));
    out
}

/// The windows that open from nodes, and from those windows.
fn opened_in<'a>(nodes: impl Iterator<Item = &'a Node>, boxes: &[Node], parts: &[Part]) -> Vec<Node> {
    fn look(n: &Node, parts: &[Part], out: &mut Vec<String>) {
        match n {
            Node::Tag(t) => {
                out.extend(t.get("data-opens").map(|o| o.is().to_string()));
                t.get("data-does").into_iter().for_each(|o| said_in(o.is(), out));
                t.kids.iter().for_each(|k| look(k, parts, out))
            }
            Node::Use(u) => {
                look(&parts[u.part].body, parts, out);
                for g in &u.given {
                    match g {
                        Given::Nodes(n) => n.iter().for_each(|k| look(k, parts, out)),
                        // What each opens may be what differs between the uses of a part.
                        Given::Say(s) => {
                            said_in(s.is(), out);
                            out.push(s.is().into())
                        }
                    }
                }
            }
            _ => {}
        }
    }
    /// Those an interaction opens.
    fn said_in(does: &str, out: &mut Vec<String>) {
        out.extend(does.split("\"window\":\"").skip(1).filter_map(|s| Some(s.split_once('"')?.0.to_string())))
    }
    let mut asked = vec![];
    nodes.for_each(|n| look(n, parts, &mut asked));
    let mut taken = vec![];
    let mut i = 0;
    while let Some(id) = asked.get(i).cloned() {
        i += 1;
        let of = |n: &Node| matches!(n, Node::Tag(t) if t.get("id").is_some_and(|v| v.is() == id));
        if let Some(at) = boxes.iter().position(of).filter(|at| !taken.contains(at)) {
            taken.push(at);
            look(&boxes[at], parts, &mut asked)
        }
    }
    taken.sort_unstable();
    taken.into_iter().map(|i| boxes[i].clone()).collect()
}

/// Files under names of their own in one folder, with the address each has in the site.
struct Shelf(Vec<(String, String)>);
impl Shelf {
    fn of(files: &[File]) -> Shelf {
        let mut out: Vec<(String, String)> = vec![];
        for f in files {
            let name = f.path.rsplit('/').next().unwrap_or("file");
            let name: String = name.chars().map(|c| if c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.') { c } else { '-' }).collect();
            let name = (1..).map(|n| if n == 1 { name.clone() } else { format!("{n}-{name}") }).find(|n| !out.iter().any(|o| o.1.eq_ignore_ascii_case(n))).unwrap_or(name.clone());
            out.push((format!("/{}", crate::links::escape_url(&f.path)), name))
        }
        // The longest first: one address may start another.
        out.sort_by_key(|o| std::cmp::Reverse(o.0.len()));
        Shelf(out)
    }
    /// A text with each address in it changed.
    fn put(&self, s: &str, to: &dyn Fn(&str) -> String) -> String {
        if !s.contains("/images/") && !s.contains("/fonts/") {
            return s.into();
        }
        self.0.iter().fold(s.to_string(), |s, (from, name)| s.replace(from, &to(name)))
    }
    fn name(&self, address: &str) -> Option<&str> {
        self.0.iter().find(|o| o.0 == address).map(|o| o.1.as_str())
    }
}

/// An element kept as the document has it: its name, its attributes, and what is in it.
fn opened(markup: &str) -> Option<(&str, Vec<(String, String)>, &str)> {
    let s = markup.trim().strip_prefix('<')?;
    let end = s.find(|c: char| c.is_whitespace() || matches!(c, '>' | '/'))?;
    let (tag, mut s) = s.split_at(end);
    if tag.is_empty() || !tag.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
        return None;
    }
    let mut attrs = vec![];
    loop {
        s = s.trim_start_matches(|c: char| c.is_whitespace() || c == '/');
        if let Some(inside) = s.strip_prefix('>') {
            let end = inside.rfind(&format!("</{tag}")).unwrap_or(inside.len());
            return Some((tag, attrs, &inside[..end]));
        }
        let end = s.find(|c: char| c.is_whitespace() || matches!(c, '=' | '>' | '/')).filter(|e| *e > 0)?;
        let name = s[..end].to_ascii_lowercase();
        s = s[end..].trim_start();
        let mut value = "";
        if let Some(v) = s.strip_prefix('=') {
            let v = v.trim_start();
            (value, s) = match v.chars().next()? {
                q @ ('"' | '\'') => v[1..].split_once(q)?,
                _ => v.split_at(v.find(|c: char| c.is_whitespace() || c == '>')?),
            }
        }
        attrs.push((name, value.replace("&quot;", "\"").replace("&amp;", "&")))
    }
}
fn file(path: impl Into<String>, text: impl Into<String>) -> File {
    File { path: path.into(), bytes: text.into().into_bytes() }
}

/// Takes out of the pages what all of them have around what is theirs.
fn frame_of(pages: &mut [Page]) -> Option<Frame> {
    let mut tags = vec![];
    for p in &*pages {
        let [Node::Tag(t)] = p.body.as_slice() else { return None };
        tags.push(t)
    }
    let (first, rest) = tags.split_first()?;
    let same = |t: &&Tag| t.tag == first.tag && t.lines == first.lines && t.attrs.len() == first.attrs.len() && t.attrs.iter().zip(&first.attrs).all(|(a, b)| a.0 == b.0 && (a.0 == "class" || a.1 == b.1));
    if rest.is_empty() || !rest.iter().all(same) || first.get("class").is_none() {
        return None;
    }
    let shared = |from_end: bool| {
        let at = |t: &Tag, i: usize| if from_end { t.kids.len().checked_sub(i + 1).map(|i| t.kids[i].clone()) } else { t.kids.get(i).cloned() };
        (0..first.kids.len()).take_while(|i| rest.iter().all(|t| at(t, *i) == at(first, *i))).count()
    };
    let before = shared(false);
    let least = tags.iter().map(|t| t.kids.len()).min().unwrap_or(0);
    let after = shared(true).min(least - before);
    // Pages that are the same have nothing of their own left.
    if before + after == 0 || before == least && tags.iter().all(|t| t.kids.len() == before) {
        return None;
    }
    let mut tag = (*first).clone();
    let kids = std::mem::take(&mut tag.kids);
    let frame = Frame { tag, before: kids[..before].to_vec(), after: kids[kids.len() - after..].to_vec() };
    for p in pages {
        let Some(Node::Tag(mut t)) = p.body.pop() else { continue };
        p.class = t.get("class").map_or("", |c| c.is()).into();
        t.kids.truncate(t.kids.len() - after);
        p.body = t.kids.split_off(before)
    }
    Some(frame)
}

/// The language words are in, told by the small ones; English when they say nothing.
fn language(words: &str) -> &'static str {
    const SMALL: &[(&str, &[&str])] = &[
        ("en", &["the", "and", "of", "to", "your", "with", "for", "is", "you", "our"]),
        ("fr", &["le", "les", "des", "et", "une", "pour", "votre", "vous", "dans", "avec", "du", "nos"]),
        ("de", &["der", "die", "das", "und", "mit", "für", "ein", "eine", "ist", "wir", "sie"]),
        ("es", &["el", "los", "las", "y", "una", "para", "con", "del", "tu", "por"]),
        ("it", &["il", "gli", "e", "una", "per", "con", "della", "di", "che", "tuo"]),
        ("pt", &["os", "e", "uma", "para", "com", "do", "da", "seu", "não", "você"]),
        ("nl", &["de", "het", "een", "en", "van", "voor", "met", "je", "wij"]),
        ("pl", &["i", "w", "z", "na", "dla", "się", "jest", "nie", "twój"]),
        ("ru", &["и", "в", "на", "для", "с", "не", "вы", "мы", "ваш"]),
    ];
    let in_range = |a: char, b: char| words.chars().filter(|c| (a..=b).contains(c)).count();
    if in_range('\u{3040}', '\u{30ff}') > 0 {
        return "ja";
    }
    if in_range('\u{4e00}', '\u{9fff}') > 0 {
        return "zh";
    }
    let mut found = [0usize; 9];
    for w in words.to_lowercase().split(|c: char| !c.is_alphabetic()) {
        for (n, (_, small)) in found.iter_mut().zip(SMALL) {
            *n += small.contains(&w) as usize
        }
    }
    let most = found.iter().max().copied().unwrap_or(0);
    found.iter().position(|n| *n == most && most > 0).map_or("en", |i| SMALL[i].0)
}

#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_act;
#[cfg(test)]
mod tests_play;
