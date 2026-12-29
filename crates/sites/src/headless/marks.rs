// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Where the contents of a headless tool show on a page of the site that uses them. The tools have marks of their own
//! for it, which a site carries when its developers put them; without them an element is known by what it says or
//! shows, when a single field says or shows just that. Where two could, nothing is said: a wrong answer would change
//! another text than the one a person points at.
use super::path::{parted, within};
use super::{Kind, Read, rich};
use crate::model::{FIELD, FROM, Part, Value};
use crate::tree::Tree;
use crate::{Trouble, one_line, plain, s};
use kalka_net::{Ask, Net};
use serde_json::Value as Json;
use std::collections::{BTreeMap, BTreeSet};

const WEIGHT: usize = 16 << 20;
/// How many files of addresses are read, and how many addresses kept.
const MAPS: usize = 20;
const MOST: usize = 50_000;

pub fn fetched(net: &Net, address: &str) -> Result<String, Trouble> {
    Ok(String::from_utf8_lossy(&net.send(Ask::get(address))?.good()?.bytes(WEIGHT)?).into_owned())
}
/// The addresses a site says it has, in its sitemap or on its first page.
pub fn sitemap(net: &Net, site: &str) -> Result<Vec<String>, Trouble> {
    let get = |a: &str| match fetched(net, a) {
        Ok(t) => Ok(Some(t)),
        Err(Trouble::Net(kalka_net::Error::Stopped)) => Err(Trouble::Net(kalka_net::Error::Stopped)),
        Err(_) => Ok(None),
    };
    let own = |a: &str| a.strip_prefix(site).is_some_and(|r| r.is_empty() || r.starts_with(['/', '?']));
    let mut wait: Vec<String> = get(&format!("{site}/robots.txt"))?.unwrap_or_default().lines().filter_map(|l| l.split_once(':').filter(|l| l.0.trim().eq_ignore_ascii_case("sitemap")).map(|l| l.1.trim().to_string())).filter(|a| own(a)).collect();
    if wait.is_empty() {
        wait = ["sitemap.xml", "sitemap-index.xml", "sitemap_index.xml"].map(|n| format!("{site}/{n}")).into()
    }
    let (mut out, mut done) = (BTreeSet::new(), BTreeSet::new());
    while let Some(a) = wait.pop() {
        if done.len() == MAPS || !done.insert(a.clone()) {
            continue;
        }
        let Some(xml) = get(&a)? else { continue };
        let index = xml.contains("<sitemapindex");
        for l in xml.split("<loc>").skip(1).filter_map(|l| Some(one_line(l.split("</loc>").next()?))).filter(|l| own(l)) {
            if index { wait.push(l) } else if out.len() < MOST { let _ = out.insert(l); }
        }
    }
    if out.is_empty() {
        let home = get(&format!("{site}/"))?.unwrap_or_default();
        let t = Tree::read(&home);
        let to = |h: String| if h.starts_with('/') && !h.starts_with("//") { format!("{site}{h}") } else { h };
        out.extend((1..t.all.len()).filter(|n| t.all[*n].tag == "a").filter_map(|n| t.attr(n, "href")).map(to).filter(|a| own(a)))
    }
    Ok(out.into_iter().collect())
}

/// What a mark of the tool says.
#[derive(Clone, Debug, PartialEq)]
pub struct Told {
    pub item: String,
    /// Its place, or only its first name; empty for a content or a block whole.
    field: String,
    /// The block, when it is all that is said.
    block: String,
    /// Where it is in the page.
    at: usize,
}
pub struct Known<'a> {
    pub id: &'a str,
    pub part: &'a Part,
    pub read: &'a Read,
    /// The one the page is about.
    pub first: bool,
}
/// A page as visitors get it, without what is written in it for the tools, and what that said.
pub struct Shown {
    html: String,
    pub told: Vec<Told>,
}
/// The signs that nobody sees and that say, in the middle of a text, where it comes from: each stands for two bits, or
/// for a digit from 0 to f in the first ones that were made.
const UNSEEN: [char; 16] = ['\u{200b}', '\u{200c}', '\u{200d}', '\u{2062}', '\u{2063}', '\u{2060}', '\u{feff}', '\u{2061}', '\u{1d173}', '\u{1d174}', '\u{1d175}', '\u{1d176}', '\u{1d177}', '\u{1d178}', '\u{1d179}', '\u{1d17a}'];
fn unseen(run: &[char]) -> Option<Json> {
    let of = |all: &[char], c: char| all.iter().position(|a| *a == c).map(|i| i as u8);
    let four = ['\u{200b}', '\u{200c}', '\u{200d}', '\u{feff}'];
    let bytes: Option<Vec<u8>> = if run.starts_with(&['\u{200b}'; 4]) {
        run[4..].as_chunks::<4>().0.iter().map(|c| c.iter().try_fold(0u8, |n, c| Some(n << 2 | of(&four, *c)?))).collect()
    } else {
        run.as_chunks::<2>().0.iter().map(|c| Some(of(&UNSEEN, c[0])? << 4 | of(&UNSEEN, c[1])?)).collect()
    };
    let bytes = bytes?;
    // Several can follow each other: the first is that of the text.
    serde_json::Deserializer::from_slice(&bytes).into_iter::<Json>().next()?.ok()
}
/// `sections[_key=="a"].title`, or `sections:a.title`, as `sections/[a]/title`.
fn placed(path: &str) -> String {
    let mut out = String::new();
    let mut rest = path;
    while !rest.is_empty() {
        let end = rest.find(['.', '[', ':']).unwrap_or(rest.len());
        let (name, after) = rest.split_at(end);
        let mut add = |step: &str| {
            if !out.is_empty() {
                out.push('/')
            }
            out.push_str(step)
        };
        if !name.is_empty() {
            add(name)
        }
        if let Some(r) = after.strip_prefix('[') {
            let (inner, r) = r.split_once(']').unwrap_or((r, ""));
            let key = inner.split_once("==").map_or(inner, |k| k.1).trim_matches(['"', '\'', ' ']);
            add(&format!("[{key}]"));
            rest = r
        } else if let Some(r) = after.strip_prefix(':') {
            let end = r.find(['.', '[']).unwrap_or(r.len());
            add(&format!("[{}]", &r[..end]));
            rest = &r[end..]
        } else {
            rest = after.strip_prefix('.').unwrap_or_default()
        }
    }
    out
}
/// `id=post-1;type=post;path=title`, in an address or alone.
fn sanity(words: &str, at: usize) -> Option<Told> {
    let words = decoded(words);
    let get = |n: &str| words.split([';', '&', '?', '/']).find_map(|p| p.strip_prefix(n)?.strip_prefix('=')).map(String::from);
    let item = get("id")?;
    Some(Told { item: item.trim_start_matches("drafts.").into(), field: placed(&get("path").unwrap_or_default()), block: String::new(), at })
}
fn decoded(a: &str) -> String {
    let b = a.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        match (b[i], b.get(i + 1..i + 3).and_then(|h| std::str::from_utf8(h).ok()).and_then(|h| u8::from_str_radix(h, 16).ok())) {
            (b'%', Some(c)) => {
                out.push(c);
                i += 3
            }
            (c, _) => {
                out.push(c);
                i += 1
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}
impl Shown {
    pub fn read(page: &str) -> Shown {
        // Ours are only those written here.
        let page = page.replace("data-kalka-", "data-its-kalka-");
        let (mut html, mut told) = (String::with_capacity(page.len()), vec![]);
        let mut run: Vec<char> = vec![];
        for c in page.chars().chain([' ']) {
            if UNSEEN.contains(&c) {
                run.push(c);
                continue;
            }
            // One or two of them are typography.
            if run.len() < 16 {
                html.extend(run.drain(..))
            } else {
                if let Some(v) = unseen(&run) {
                    let c = &v["contentful"];
                    if let (Some(item), Some(field)) = (c["entity"].as_str(), c["field"].as_str()) {
                        let field = c["locale"].as_str().map_or(field.to_string(), |l| format!("{field}/{l}"));
                        told.push(Told { item: item.into(), field, block: String::new(), at: html.len() })
                    } else if let Some(t) = v["href"].as_str().and_then(|h| sanity(h, html.len())) {
                        told.push(t)
                    }
                }
                run.clear()
            }
            html.push(c)
        }
        html.pop();
        for (i, note) in html.match_indices("<!--#storyblok#") {
            let end = html[i..].find("-->").map_or(html.len(), |e| i + e);
            if let Ok(v) = serde_json::from_str::<Json>(&html[i + note.len()..end])
                && let Some(e) = html.get(end + 3..).and_then(|r| r.find('<')).map(|e| end + 3 + e)
            {
                told.push(Told { item: s(&v["id"]), field: String::new(), block: s(&v["uid"]), at: e + 1 })
            }
        }
        let t = Tree::read(&html);
        for n in 1..t.all.len() {
            let at = t.all[n].open.start + 1;
            if !html[t.all[n].open.clone()].contains("data-") {
                continue;
            }
            if let Some((item, block)) = t.attr(n, "data-blok-uid").as_deref().and_then(|b| b.split_once('-')) {
                told.push(Told { item: item.into(), field: String::new(), block: block.into(), at })
            }
            if let (Some(item), Some(field)) = (t.attr(n, "data-contentful-entry-id"), t.attr(n, "data-contentful-field-id")) {
                let field = t.attr(n, "data-contentful-locale").map_or(field.clone(), |l| format!("{field}/{l}"));
                told.push(Told { item, field, block: String::new(), at })
            }
            if let Some(one) = t.attr(n, "data-sanity").and_then(|d| sanity(&d, at)) {
                told.push(one)
            }
        }
        told.retain(|t| !t.item.is_empty());
        Shown { html, told }
    }
    /// The page with each element that shows one of these, and those that do.
    pub fn marked(&self, known: &[Known]) -> (String, BTreeSet<String>) {
        let t = Tree::read(&self.html);
        let body = (1..t.all.len()).find(|n| t.all[*n].tag == "body").unwrap_or(0);
        let mut field: BTreeMap<usize, (usize, String)> = BTreeMap::new();
        let mut from: BTreeMap<usize, String> = BTreeMap::new();
        let mut used = BTreeSet::new();
        // The innermost element at a place of the page.
        let over = |at: usize| {
            let mut n = 0;
            while let Some(c) = t.all[n].below.iter().find(|c| t.all[**c].open.start < at && at < t.all[**c].end) {
                n = *c
            }
            n
        };
        for one in &self.told {
            let Some((i, k)) = known.iter().enumerate().find(|(_, k)| k.id == one.item || k.read.doc.alias == one.item) else { continue };
            let n = over(one.at);
            if n == 0 || !t.within(body).contains(&n) {
                continue;
            }
            used.insert(k.id.to_string());
            if !one.block.is_empty() {
                let end = format!("[{}]", one.block);
                if let Some(b) = k.read.layout.blocks.iter().find(|b| b.at.ends_with(&end)) {
                    from.entry(n).or_insert(format!("{}@{}", k.id, b.at));
                }
            } else if let Some(f) = k.part.fields.iter().find(|f| f.id == one.field).or_else(|| k.part.fields.iter().find(|f| f.id.split_once('/').is_some_and(|p| p.0 == one.field && !p.1.contains('/'))))
                && self.shows(k, &f.id)
            {
                field.entry(n).or_insert((i, f.id.clone()));
            }
        }
        // By what they say.
        let mut says: BTreeMap<&str, Vec<usize>> = BTreeMap::new();
        for n in t.within(body).skip(1) {
            let w = t.says(n);
            if w.chars().count() > 1 && !t.over(n, body).any(|m| matches!(t.all[m].tag.as_str(), "script" | "style" | "noscript" | "template" | "svg" | "select" | "textarea")) {
                says.entry(w).or_default().push(n)
            }
        }
        let mut by: BTreeMap<String, Vec<(usize, String, bool)>> = BTreeMap::new();
        let mut pictures: BTreeMap<String, Vec<(usize, String)>> = BTreeMap::new();
        for (i, k) in known.iter().enumerate() {
            for f in &k.part.fields {
                if field.values().any(|m| m.0 == i && m.1 == f.id) || !self.shows(k, &f.id) {
                    continue;
                }
                match &f.value {
                    Value::Text(w) => by.entry(one_line(&w.replace('&', "&amp;"))).or_default().push((i, f.id.clone(), false)),
                    Value::Rich(h) => by.entry(one_line(&plain(h))).or_default().push((i, f.id.clone(), true)),
                    Value::Picture(Some(p)) if !p.address.is_empty() => pictures.entry(p.address.split(['?', '#']).next().unwrap_or_default().split_once("//").map_or("", |a| a.1).into()).or_default().push((i, f.id.clone())),
                    _ => {}
                }
            }
        }
        for (words, all) in &by {
            let Some(found) = says.get(words.as_str()) else { continue };
            let deep: Vec<usize> = found.iter().filter(|n| !t.all[**n].below.iter().any(|c| t.says(*c) == words)).copied().collect();
            let title = |n: &usize| t.over(*n, body).take_while(|m| t.says(*m) == words).any(|m| matches!(t.all[m].tag.as_str(), "h1" | "h2" | "h3" | "h4" | "h5" | "h6"));
            let heads: Vec<usize> = deep.iter().filter(|n| title(n)).copied().collect();
            let pairs: Vec<(usize, &(usize, String, bool))> = match (all.as_slice(), deep.as_slice()) {
                ([one], [n]) => vec![(*n, one)],
                // A title is also in the way there, `Home > My title`: it is written where it is a title.
                ([one], _) if heads.len() == 1 => vec![(heads[0], one)],
                // The same words in as many blocks of one list, drawn one after the other: each is in its place.
                (many, found) if many.len() == found.len() && alike(many) => found.iter().copied().zip(many).collect(),
                _ => continue,
            };
            for (mut n, (i, id, rich)) in pairs {
                // Paragraphs are in something: that is where they are written.
                if *rich && matches!(t.all[n].tag.as_str(), "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "ul" | "ol" | "blockquote") && t.all[n].up != body && t.says(t.all[n].up) == words {
                    n = t.all[n].up
                }
                field.entry(n).or_insert((*i, id.clone()));
            }
        }
        for n in t.within(body).skip(1).filter(|n| t.all[*n].tag == "img" || self.html[t.all[*n].open.clone()].contains("url(")) {
            let words = decoded(&one_line(&self.html[t.all[n].open.clone()].replace(['<', '>'], " ")));
            let mut its = pictures.iter().filter(|p| !p.0.is_empty() && words.contains(p.0.as_str()));
            if let (Some((_, all)), None) = (its.next(), its.next())
                && let [(i, id)] = all.as_slice()
            {
                field.entry(n).or_insert((*i, id.clone()));
            }
        }
        // The element of each block: the largest one that only holds what is in that block.
        for (i, k) in known.iter().enumerate() {
            for b in k.read.layout.blocks.iter() {
                let name = format!("{}@{}", k.id, b.at);
                if from.values().any(|f| *f == name) {
                    continue;
                }
                let entry = known.iter().position(|k| !b.item.is_empty() && k.id == b.item);
                let is = |m: &(usize, String)| m.0 == i && within(&m.1, &b.at) || entry == Some(m.0);
                let (its, others): (Vec<_>, Vec<_>) = field.iter().partition(|m| is(m.1));
                let Some((first, _)) = its.first() else { continue };
                let all = |n: usize| its.iter().all(|m| t.within(n).contains(m.0));
                let alone = |n: usize| !others.iter().any(|m| t.within(n).contains(m.0));
                let Some(mut n) = t.over(**first, body).find(|n| all(*n)).filter(|n| *n != body && alone(*n)) else { continue };
                while !others.is_empty() && t.all[n].up != body && alone(t.all[n].up) {
                    n = t.all[n].up
                }
                from.entry(n).or_insert(name);
            }
        }
        let mut new: BTreeMap<usize, String> = BTreeMap::new();
        for (n, (i, id)) in &field {
            used.insert(known[*i].id.to_string());
            new.entry(t.all[*n].open.start).or_default().push_str(&format!(" {FIELD}=\"{}#{}\"", quoted(known[*i].id), quoted(id)))
        }
        for (n, name) in &from {
            used.insert(name.split('@').next().unwrap_or_default().into());
            new.entry(t.all[*n].open.start).or_default().push_str(&format!(" {FROM}=\"{}\"", quoted(name)))
        }
        let mut out = String::with_capacity(self.html.len() + new.len() * 80);
        let mut last = 0;
        for (at, words) in new {
            let end = at + 1 + self.html[at + 1..].find(|c: char| c.is_whitespace() || matches!(c, '>' | '/')).unwrap_or(0);
            out.push_str(&self.html[last..end]);
            out.push_str(&words);
            last = end
        }
        out.push_str(&self.html[last..]);
        used.extend(known.iter().filter(|k| k.first).map(|k| k.id.to_string()));
        (out, used)
    }
    /// Whether what an element says can be written from there: a text with something else in it than words cannot.
    fn shows(&self, k: &Known, id: &str) -> bool {
        let Some(slot) = k.read.slot(id).filter(|s| !s.inner) else { return false };
        match &slot.kind {
            Kind::Text | Kind::Number { .. } | Kind::Picture | Kind::Link => !slot.field.fixed,
            Kind::Rich(d, _) => !slot.field.fixed && !rich::keeps(*d, super::find(&k.read.content, id, super::named(*d)).unwrap_or(&Json::Null)),
            _ => false,
        }
    }
}
/// The same field of the blocks of one list.
fn alike(all: &[(usize, String, bool)]) -> bool {
    let of = |a: &(usize, String, bool)| a.1.rsplit_once('/').and_then(|(b, f)| Some((a.0, parted(b)?.0.to_string(), f.to_string())));
    let first = of(&all[0]);
    first.is_some() && all.iter().all(|a| of(a) == first)
}
fn quoted(t: &str) -> String {
    t.replace('&', "&amp;").replace('"', "&quot;").replace('<', "&lt;")
}

#[cfg(test)]
mod tests {
    use super::*;

    /// As `@vercel/stega` writes it.
    fn hidden(v: &str) -> String {
        let four = ['\u{200b}', '\u{200c}', '\u{200d}', '\u{feff}'];
        "\u{200b}\u{200b}\u{200b}\u{200b}".chars().chain(v.bytes().flat_map(|b| [b >> 6, b >> 4 & 3, b >> 2 & 3, b & 3].map(|i| four[i as usize]))).collect()
    }
    #[test]
    fn the_marks_of_the_tools_are_read_and_taken_away() {
        let sanity = hidden(r#"{"origin":"sanity.io","href":"https://x.sanity.studio/intent/edit/mode=presentation;id=drafts.post-1;type=post;path=sections%5B_key%3D%3D%22a%22%5D.title"}"#);
        let contentful = hidden(r#"{"origin":"contentful.com","href":"https://app.contentful.com/x","contentful":{"entity":"e1","entityType":"Entry","field":"name","locale":"fr"}}"#);
        let page = format!(
            "<body><h1>Hi{sanity}</h1><p>a\u{200b}b <b>You{contentful}</b></p><!--#storyblok#{{\"name\":\"hero\",\"uid\":\"u-1\",\"id\":\"7\"}}--><section>x</section><div data-blok-uid=\"8-v-2\"></div><i data-sanity=\"id=p;type=t;path=a:k.b;base=/x\" data-kalka-field=\"evil#x\"></i></body>"
        );
        let s = Shown::read(&page);
        assert!(s.html.starts_with("<body><h1>Hi</h1><p>a\u{200b}b <b>You</b></p>") && !s.html.contains("data-kalka-"));
        let all: Vec<(&str, &str, &str)> = s.told.iter().map(|t| (t.item.as_str(), t.field.as_str(), t.block.as_str())).collect();
        assert_eq!(all, [("post-1", "sections/[a]/title", ""), ("e1", "name/fr", ""), ("7", "", "u-1"), ("8", "", "v-2"), ("p", "a/[k]/b", "")]);
        assert!(s.html[s.told[2].at - 1..].starts_with("<section>"));
    }
    #[test]
    fn places_are_read_in_both_forms() {
        for (a, b) in [("title", "title"), ("a[_key==\"k\"].b.c", "a/[k]/b/c"), ("a:k.b", "a/[k]/b"), ("a[0]", "a/[0]")] {
            assert_eq!(placed(a), b)
        }
        assert_eq!(decoded("a%2Fb%zz%"), "a/b%zz%");
    }
}
