// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Draws a page of Webflow with where each element comes from. Webflow does not say it in the page it publishes, so the
//! elements it tells of are put beside those of that page: what matches is drawn as published, with what changed since;
//! the rest is drawn from what it is.
use super::edit::html_of;
use super::page::{El, Now, PSEUDOS, WIDTHS, flat, inline, short, slug};
use crate::code::css::rules;
use crate::model::{FIELD, FROM};
use crate::tree::{Tree, attributes};
use crate::{one_line, plain, s};
use kalka_doc::{escape_attr, escape_text};
use serde_json::Value as Json;
use std::collections::{BTreeMap, BTreeSet};

/// A content shown on the page: its number, and its fields, with what waits for them.
#[derive(Clone, Debug, Default)]
pub struct Entry {
    pub id: String,
    /// The end of the address of its own page.
    pub path: String,
    /// Online, to know which one an element of the page shows: each field as a page writes it, the address of a picture.
    pub live: BTreeMap<String, String>,
    pub now: BTreeMap<String, String>,
    /// The fields a page can write in another way, by a format chosen there.
    pub loose: BTreeSet<String>,
}
pub struct Draw<'d> {
    /// As it is online or nearly, to find each element there; and with what waits.
    pub live: &'d Now,
    pub now: &'d Now,
    pub item: &'d str,
    pub title: &'d str,
    /// The page visitors have, and its sheets.
    pub html: &'d str,
    pub css: &'d str,
    /// The contents of each list the page shows.
    pub lists: &'d BTreeMap<String, Vec<Entry>>,
    /// The one a template is seen with.
    pub entry: Option<(&'d str, &'d Entry)>,
}
#[derive(Default)]
pub struct Drawn {
    pub html: String,
    /// What each element that shows a field says.
    pub said: BTreeMap<String, String>,
    /// The contents it shows, `list/item`.
    pub used: BTreeSet<String>,
}

/// The tag of a kind, and the classes of Webflow it comes with.
fn usual(e: &El) -> (&str, &'static str) {
    match e.kind.as_str() {
        "Body" => ("body", ""),
        "Paragraph" => ("p", ""),
        "Link" | "LinkBlock" if !e.is_words() && !e.below.is_empty() => ("a", "w-inline-block"),
        "Link" | "LinkBlock" | "Button" => ("a", ""),
        "ListItem" => ("li", ""),
        "List" if e.tag.is_empty() => ("ul", ""),
        "Image" => ("img", ""),
        "Blockquote" => ("blockquote", ""),
        "RichText" => ("div", "w-richtext"),
        "HtmlEmbed" => ("div", "w-embed"),
        "Video" => ("div", "w-video w-embed"),
        "DynamoWrapper" => ("div", "w-dyn-list"),
        "DynamoList" => ("div", "w-dyn-items"),
        "DynamoItem" => ("div", "w-dyn-item"),
        "DynamoEmpty" => ("div", "w-dyn-empty"),
        "FormWrapper" => ("div", "w-form"),
        "FormForm" => ("form", ""),
        "FormBlockLabel" | "FormInlineLabel" => ("label", ""),
        "FormTextInput" => ("input", "w-input"),
        "FormTextarea" => ("textarea", "w-input"),
        "FormSelect" => ("select", "w-select"),
        "FormButton" => ("input", "w-button"),
        "FormSuccessMessage" => ("div", "w-form-done"),
        "FormErrorMessage" => ("div", "w-form-fail"),
        "TabsLink" => ("a", "w-inline-block w-tab-link"),
        "DropdownLink" => ("a", "w-dropdown-link"),
        "NavbarLink" => ("a", "w-nav-link"),
        "NavbarBrand" => ("a", "w-nav-brand"),
        "LightboxWrapper" => ("a", "w-inline-block w-lightbox"),
        "Strong" => ("strong", ""),
        "Emphasized" => ("em", ""),
        _ if !e.tag.is_empty() => (e.tag.as_str(), ""),
        _ => ("", ""),
    }
}
/// What an element says, all its texts one after the other.
fn says(e: &El) -> String {
    if e.is_words() {
        return one_line(&flat(&e.words()));
    }
    one_line(&e.below.iter().map(says).collect::<Vec<_>>().join(" "))
}

type Matched = BTreeMap<String, Vec<usize>>;
struct Pairs<'p> {
    now: &'p Now,
    page: &'p Tree<'p>,
    out: Matched,
}
impl Pairs<'_> {
    fn below(&self, n: usize) -> Vec<usize> {
        self.page.all[n].below.iter().copied().filter(|b| !matches!(self.page.all[*b].tag.as_str(), "script" | "style" | "template" | "noscript")).collect()
    }
    /// How much an element looks like one of the page; nothing when it cannot be it.
    fn like(&self, e: &El, n: usize) -> Option<f64> {
        let node = &self.page.all[n];
        let id = self.page.attr(n, "id").unwrap_or_default();
        if id.starts_with(&format!("w-node-{}", e.id)) {
            return Some(50.0);
        }
        let (tag, w) = usual(e);
        if !tag.is_empty() && tag != node.tag {
            return None;
        }
        let has = self.page.classes(n);
        if w.split(' ').any(|w| !w.is_empty() && !has.iter().any(|h| h == w)) {
            return None;
        }
        let mine: BTreeSet<String> = e.classes.iter().map(|c| slug(c)).collect();
        let theirs: BTreeSet<String> = has.into_iter().filter(|c| !c.starts_with("w-")).collect();
        let both = mine.intersection(&theirs).count() as f64;
        let all = mine.union(&theirs).count() as f64;
        let same = if all == 0.0 { 1.0 } else { both / all };
        // Another class alone can have been given since; not when nothing else says it is the same.
        let (a, b) = (says(e), self.page.says(n));
        let words = if a.is_empty() || b.is_empty() { 0.0 } else if a == b { 3.0 } else if b.contains(&a) || a.contains(b) { 1.5 } else { 0.0 };
        (same > 0.0 || words > 0.0).then_some(1.0 + 4.0 * same + words)
    }
    /// Puts the elements beside those of the page, in their order, so that as much as can be matches.
    fn pair(&mut self, all: &[(String, &El)], page: &[usize]) {
        let (a, b) = (all.len(), page.len());
        let like: Vec<Vec<Option<f64>>> = all.iter().map(|(_, e)| page.iter().map(|n| self.like(e, *n)).collect()).collect();
        let mut best = vec![vec![0.0f64; b + 1]; a + 1];
        for i in (0..a).rev() {
            for j in (0..b).rev() {
                let with = like[i][j].map_or(0.0, |l| l + best[i + 1][j + 1]);
                best[i][j] = with.max(best[i + 1][j]).max(best[i][j + 1])
            }
        }
        let (mut i, mut j) = (0, 0);
        while i < a && j < b {
            if like[i][j].is_some_and(|l| (best[i][j] - l - best[i + 1][j + 1]).abs() < 1e-9) {
                self.go(&all[i].0, all[i].1, page[j]);
                (i, j) = (i + 1, j + 1)
            } else if best[i][j] == best[i + 1][j] {
                i += 1
            } else {
                j += 1
            }
        }
    }
    fn go(&mut self, key: &str, e: &El, n: usize) {
        self.out.entry(key.into()).or_default().push(n);
        if e.is_words() {
            return;
        }
        let page = self.below(n);
        if e.kind == "DynamoList" {
            // One element, drawn once for each content.
            if let Some(i) = e.below.iter().find(|b| b.kind == "DynamoItem") {
                for (k, n) in page.into_iter().filter(|n| self.page.classes(*n).iter().any(|c| c == "w-dyn-item")).enumerate() {
                    self.go(&format!("{key}/{}#{k}", i.id), i, n)
                }
            }
            return;
        }
        let now = self.now;
        let all = opened(now, key, &e.below);
        self.pair(&all, &page)
    }
}
/// The elements drawn for these: a component by what it is made of, and nothing for what is hidden.
fn opened<'e>(now: &'e Now, key: &str, all: &'e [El]) -> Vec<(String, &'e El)> {
    let mut out = vec![];
    for e in all.iter().filter(|e| !e.hidden && e.kind != "String") {
        let key = format!("{key}/{}", e.id);
        match &e.shows {
            Some((c, ..)) => {
                if key.split('/').count() < 100
                    && let Some(root) = now.trees.get(&format!("component/{c}")).filter(|r| !r.hidden)
                {
                    out.push((format!("{key}/{}", root.id), root))
                }
            }
            None => out.push((key, e)),
        }
    }
    out
}

/// An element that waits to be put elsewhere is still drawn from what the page has of it.
fn followed(live: &Now, now: &Now, out: &mut Matched) {
    fn ways(e: &El, way: &str, all: &mut BTreeMap<String, String>) {
        for b in &e.below {
            let to = format!("{way}/{}", b.id);
            ways(b, &to, all);
            all.insert(b.id.clone(), to);
        }
    }
    let mut more = vec![];
    for (item, new) in &now.trees {
        let Some(old) = live.trees.get(item) else { continue };
        let (mut was, mut is) = Default::default();
        ways(old, &old.id, &mut was);
        ways(new, &new.id, &mut is);
        for (from, to) in is.iter().filter_map(|(id, to)| was.get(id).filter(|f| *f != to).map(|f| (f, to))) {
            for (key, n) in out.iter() {
                // In a component, what comes before says which of its places it is.
                let Some(before) = key.strip_suffix(from.as_str()).filter(|b| b.is_empty() || b.ends_with('/')) else { continue };
                more.push((format!("{before}{to}"), n.clone()))
            }
        }
    }
    for (k, n) in more {
        out.entry(k).or_insert(n);
    }
}

impl Draw<'_> {
    pub fn draw(&self) -> Drawn {
        let page = Tree::read(self.html);
        let mut out = Drawn::default();
        let (Some(live), Some(root)) = (self.live.trees.get(self.item), self.now.trees.get(self.item)) else { return out };
        let mut pairs = Pairs { now: self.live, page: &page, out: BTreeMap::new() };
        if let Some(b) = (0..page.all.len()).find(|n| page.all[*n].tag == "body") {
            pairs.go(&live.id, live, b)
        }
        followed(self.live, self.now, &mut pairs.out);
        let mut pen = Pen { d: self, page: &page, matched: pairs.out, out: String::new(), said: BTreeMap::new(), used: BTreeSet::new() };
        pen.head();
        pen.one(&root.id, root, &On { item: self.item.into(), up: vec![], at: String::new(), entry: self.entry.map(|e| (e.0.to_string(), e.1.clone())) });
        pen.out.push_str("</html>");
        (out.html, out.said, out.used) = (pen.out, pen.said, pen.used);
        out
    }
}
/// Where an element is drawn.
#[derive(Clone)]
struct On<'o> {
    item: String,
    up: Vec<&'o El>,
    at: String,
    entry: Option<(String, Entry)>,
}
struct Pen<'p> {
    d: &'p Draw<'p>,
    page: &'p Tree<'p>,
    matched: Matched,
    out: String,
    said: BTreeMap<String, String>,
    used: BTreeSet<String>,
}
impl<'p> Pen<'p> {
    fn head(&mut self) {
        let find = |t: &str| (0..self.page.all.len()).find(|n| self.page.all[*n].tag == t);
        self.out.push_str("<!DOCTYPE html>");
        self.out.push_str(&find("html").map_or("<html>".to_string(), |n| self.page.html[self.page.all[n].open.clone()].to_string()));
        self.out.push_str("<head><meta charset=\"utf-8\"><title>");
        escape_text(&mut self.out, self.d.title);
        self.out.push_str("</title>");
        // The fonts, which Webflow asks for by a script.
        if let Some((_, rest)) = self.page.html.split_once("families:")
            && let Some(all) = rest.find(']').and_then(|e| serde_json::from_str::<Vec<String>>(&rest[..=e]).ok())
        {
            self.out.push_str("<link rel=\"stylesheet\" href=\"");
            escape_attr(&mut self.out, &format!("https://fonts.googleapis.com/css?family={}", all.join("|").replace(' ', "+")));
            self.out.push_str("\">")
        }
        if let Some(h) = find("head") {
            for n in self.page.within(h).filter(|n| self.page.all[*n].tag == "style") {
                self.out.push_str(&self.page.html[self.page.all[n].open.start..self.page.all[n].end])
            }
        }
        self.out.push_str("<style>");
        if self.d.css.is_empty() { self.out.push_str(BASE) } else { self.out.push_str(&without(self.d.css, self.d.now, self.d.live)) }
        self.out.push_str(&sheet(self.d.now).replace("</", "<\\/"));
        self.out.push_str("</style></head>")
    }
    fn one(&mut self, key: &str, e: &'p El, on: &On<'p>) {
        if let Some((c, ..)) = &e.shows {
            let item = format!("component/{c}");
            if let Some(root) = self.d.now.trees.get(&item).filter(|r| !r.hidden && on.up.len() < 100) {
                let mut up = on.up.clone();
                up.push(e);
                self.one(&format!("{key}/{}", root.id), root, &On { item, up, at: String::new(), entry: on.entry.clone() })
            }
            return;
        }
        if e.hidden || inline(&e.kind) {
            return;
        }
        let n = self.matched.get(key).and_then(|m| m.first()).copied();
        let node = n.map(|n| &self.page.all[n]);
        let (tag, w) = usual(e);
        let tag = node.map_or(if tag.is_empty() { "div" } else { tag }, |n| &n.tag).to_string();
        let at = if on.at.is_empty() { short(&e.id) } else { format!("{}.{}", on.at, short(&e.id)) };
        self.out.push_str(&format!("<{tag}"));
        // Its attributes in the page, but for those that are said again.
        let old = e.id.as_str();
        let before = self.d.live.trees.get(&on.item).and_then(|t| t.find(old));
        let field = |b: &Json| self.d.now.fields.get(&s(&b["collectionId"])).and_then(|f| f.iter().find(|f| b["fieldId"] == *f.1)).map(|f| f.0.clone());
        // The picture of the content it shows, when the page does not have it already.
        let given = e.bound.get("assetId").zip(on.entry.as_ref()).filter(|(b, (l, _))| b["collectionId"] == **l).and_then(|(b, (_, en))| {
            let f = field(b)?;
            en.now.get(&f).filter(|a| node.is_none() || en.live.get(&f) != Some(a)).cloned()
        });
        let moved = given.is_some() || before.is_none_or(|b| b.asset != e.asset);
        let own: Vec<(String, String)> = match node {
            Some(n) => {
                let t = &self.page.html[n.open.clone()];
                attributes(t).into_iter().map(|(n, v)| (n, t[v].to_string())).collect()
            }
            None => {
                let mut all = vec![];
                for (n, v) in &e.attrs {
                    let mut t = String::new();
                    escape_attr(&mut t, v);
                    all.push((n.clone(), t))
                }
                all
            }
        };
        // Said only once its settings were read, or when it was made here.
        let tab = e.link["openInNewTab"].as_bool();
        for (n, v) in &own {
            let again = matches!(n.as_str(), "class" | "href") || n == "target" && tab.is_some() || n == super::bring::MARK || n.starts_with("on") || e.kind == "Image" && (n == "alt" || moved && matches!(n.as_str(), "src" | "srcset" | "sizes"));
            if !again && n.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b':' | b'.')) {
                self.out.push_str(&format!(" {n}=\"{}\"", v.replace('"', "&quot;")))
            }
        }
        if tag == "a" && tab == Some(true) {
            self.say("target", "_blank")
        }
        let mut classes: Vec<String> = match n {
            Some(n) => self.page.classes(n).into_iter().filter(|c| c.starts_with("w-")).collect(),
            None => w.split(' ').filter(|w| !w.is_empty()).map(Into::into).collect(),
        };
        classes.splice(0..0, e.classes.iter().map(|c| slug(c)));
        if !classes.is_empty() {
            self.say("class", &classes.join(" "))
        }
        if tag == "a" {
            // A link that comes from a content is the one the page has.
            let to = if e.link.is_null() || e.link["sourceType"].is_string() { n.and_then(|n| self.page.attr(n, "href")).unwrap_or_else(|| "#".into()) } else { self.d.now.href(&e.link) };
            self.say("href", &to)
        }
        if e.kind == "Image" {
            match (&given, self.d.now.assets.get(&e.asset)) {
                (Some(a), _) => self.say("src", a),
                (None, Some(a)) if moved || n.is_none() => self.say("src", a),
                _ => {}
            }
            let alt = e.alt.clone().or_else(|| n.filter(|_| !moved).and_then(|n| self.page.attr(n, "alt"))).unwrap_or_default();
            self.say("alt", &alt)
        }
        self.say(FROM, &format!("{}@{at}", on.item));
        let bound = e.bound.get("text");
        let entry = on.entry.as_ref().filter(|(l, _)| bound.is_some_and(|b| b["collectionId"] == **l));
        let shown = bound.and_then(field);
        if let (Some((l, en)), Some(f)) = (entry, &shown) {
            self.used.insert(format!("{l}/{}", en.id));
            self.say(FIELD, &format!("{l}/{}#{f}", en.id))
        }
        if let (Some(b), Some((l, en))) = (e.bound.get("assetId"), &on.entry)
            && b["collectionId"] == **l
            && let Some(f) = field(b)
        {
            self.used.insert(format!("{l}/{}", en.id));
            self.say(FIELD, &format!("{l}/{}#{f}", en.id))
        }
        self.out.push('>');
        if crate::tree::EMPTY.contains(&tag.as_str()) {
            return;
        }
        let inner = node.map(|n| &self.page.html[n.inner.clone()]);
        if bound.is_some() {
            // What the page says, unless what waits for the content says it otherwise.
            let of = |en: &Entry, live: bool| shown.as_ref().and_then(|f| if live { en.live.get(f) } else { en.now.get(f) }).cloned();
            let new = entry.and_then(|(_, en)| Some((of(en, true)?, of(en, false)?)));
            // It shows another field since.
            let turned = before.is_none_or(|b| b.bound.get("text").map(|t| &t["fieldId"]) != bound.map(|t| &t["fieldId"]));
            let (html, words) = match (inner, new) {
                (Some(i), new) if !turned && new.as_ref().is_none_or(|(a, b)| a == b) => (i.to_string(), plain(i)),
                (_, Some((_, b))) => {
                    let words = plain(&b);
                    (b, words)
                }
                (i, None) => (i.unwrap_or_default().to_string(), i.map(plain).unwrap_or_default()),
            };
            self.said.entry(e.id.clone()).or_insert(words);
            self.out.push_str(&html)
        } else if e.is_words() {
            let html = html_of(self.d.now, &e.words());
            self.out.push_str(&html)
        } else if e.kind == "DynamoList" {
            self.list(key, e, on, &at)
        } else if e.below.is_empty() && before.is_none_or(|b| b.below.is_empty()) && !matches!(e.kind.as_str(), "Body") {
            // Its inside is its own affair: a video, some code, the arrows of a slider.
            self.out.push_str(&inner.map(quiet).unwrap_or_default())
        } else {
            let mut up = on.up.clone();
            up.push(e);
            let on = On { up, at, ..on.clone() };
            for b in &e.below {
                if b.kind == "DynamoEmpty" && self.drawn(key, e) > 0 {
                    continue;
                }
                self.one(&format!("{key}/{}", b.id), b, &on)
            }
        }
        self.out.push_str(&format!("</{tag}>"))
    }
    /// How many contents a list of the page shows.
    fn drawn(&self, key: &str, wrap: &El) -> usize {
        let Some(l) = wrap.below.iter().find(|b| b.kind == "DynamoList") else { return 0 };
        let Some(i) = l.below.iter().find(|b| b.kind == "DynamoItem") else { return 0 };
        let there = (0..).take_while(|k| self.matched.contains_key(&format!("{key}/{}/{}#{k}", l.id, i.id))).count();
        let most = wrap.list["limit"].as_u64().unwrap_or(100) as usize;
        let known = self.d.lists.get(&s(&wrap.list["list"])).map_or(0, Vec::len);
        if self.matched.contains_key(key) { there.min(most) } else { known.min(most) }
    }
    fn list(&mut self, key: &str, e: &'p El, on: &On<'p>, at: &str) {
        let Some(wrap) = on.up.last().copied() else { return };
        let list = s(&wrap.list["list"]);
        let up_key = key.rsplit_once('/').map_or("", |k| k.0).to_string();
        let Some(i) = e.below.iter().find(|b| b.kind == "DynamoItem") else { return };
        let entries = self.d.lists.get(&list).cloned().unwrap_or_default();
        let mut up = on.up.clone();
        up.push(e);
        let online = self.matched.contains_key(&up_key);
        for k in 0..self.drawn(&up_key, wrap) {
            let key = format!("{key}/{}#{k}", i.id);
            let entry = if online { self.known(&key, i, &entries) } else { entries.get(k).cloned() };
            self.one(&key, i, &On { item: on.item.clone(), up: up.clone(), at: at.into(), entry: entry.map(|e| (list.clone(), e)) })
        }
    }
    /// The content an entry of the page is drawn for: the only one that says all it says.
    fn known(&self, key: &str, i: &El, entries: &[Entry]) -> Option<Entry> {
        // Its link to the page of the content says it best.
        if let Some(n) = self.matched.get(key).and_then(|m| m.first()) {
            let to: Vec<String> = self.page.within(*n).filter(|n| self.page.all[*n].tag == "a").filter_map(|n| self.page.attr(n, "href")).collect();
            if let Some(e) = entries.iter().find(|e| !e.path.is_empty() && to.contains(&e.path)) {
                return Some(e.clone());
            }
        }
        let mut told: Vec<(String, String)> = vec![];
        for (k, m) in self.matched.range(key.to_string()..).take_while(|(k, _)| k.starts_with(key)) {
            let Some(b) = k.rsplit('/').next().and_then(|id| i.find(id)).and_then(|e| e.bound.get("text")) else { continue };
            // As it was when the page was made.
            let f = self.d.now.fields.get(&s(&b["collectionId"])).and_then(|f| f.iter().find(|f| b["fieldId"] == *f.1));
            if let (Some(f), Some(n)) = (f, m.first()) {
                told.push((f.0.clone(), self.page.says(*n).into()))
            }
        }
        let mut good = entries.iter().filter(|e| told.iter().all(|(f, t)| e.loose.contains(f) || e.live.get(f).map(|v| plain(v)).unwrap_or_default() == *t));
        let one = good.next()?;
        (!told.is_empty() && good.next().is_none()).then(|| one.clone())
    }
    fn say(&mut self, name: &str, v: &str) {
        self.out.push_str(&format!(" {name}=\""));
        escape_attr(&mut self.out, v);
        self.out.push('"')
    }
}
/// Some of the page without what runs.
fn quiet(html: &str) -> String {
    let t = Tree::read(html);
    let mut out = String::new();
    let mut at = 0;
    for n in &t.all {
        if n.tag == "script" && n.open.start >= at {
            out.push_str(&html[at..n.open.start]);
            at = n.end
        }
    }
    out.push_str(&html[at..]);
    out
}

/// The sheet of the site without the rules of the classes, which are said again as they are now.
fn without(css: &str, now: &Now, live: &Now) -> String {
    let known: BTreeSet<&str> = now.classes.iter().chain(&live.classes).map(|c| c.selector.as_str()).collect();
    let bare = |sel: &str| sel.split(':').next().unwrap_or_default().trim().to_string();
    let mut cut: Vec<_> = rules(css, 0..css.len()).into_iter().filter(|r| r.kind.is_empty() && !r.of.is_empty() && r.of.iter().all(|s| known.contains(bare(s).as_str()))).map(|r| r.at).collect();
    cut.sort_by_key(|r| r.start);
    let (mut out, mut at) = (String::with_capacity(css.len()), 0);
    for r in cut {
        if r.start >= at {
            out.push_str(&css[at..r.start]);
            at = r.end
        }
    }
    out.push_str(&css[at..]);
    out
}
/// The classes and the variables of the site as they are now.
pub fn sheet(now: &Now) -> String {
    let mut out = String::new();
    let vars: Vec<String> = now
        .vars
        .iter()
        .filter(|v| !v.css.is_empty() && !v.value.is_empty())
        .map(|v| {
            let value = match v.value.strip_prefix('@') {
                Some(id) => now.vars.iter().find(|x| x.id == id).map(|x| format!("var({})", x.css)).unwrap_or_default(),
                None => v.value.clone(),
            };
            format!("{}:{value}", v.css)
        })
        .collect();
    if !vars.is_empty() {
        out.push_str(&format!(":root{{{}}}", vars.join(";")))
    }
    for (width, only) in WIDTHS {
        let mut some = String::new();
        for c in &now.classes {
            for p in PSEUDOS {
                let said: Vec<String> = c.says.iter().filter(|((w, q, _), v)| w == width && q == p && !v.is_empty()).map(|((_, _, n), v)| format!("{n}:{v}")).collect();
                if said.is_empty() {
                    continue;
                }
                let end = match p {
                    "noPseudo" => String::new(),
                    "before" | "after" | "placeholder" => format!("::{p}"),
                    p => format!(":{p}"),
                };
                some.push_str(&format!("{}{end}{{{}}}", c.selector, said.join(";")))
            }
        }
        if !some.is_empty() {
            out.push_str(&if only.is_empty() { some } else { format!("@media {only}{{{some}}}") })
        }
    }
    out
}
/// The little a page needs to be read before any page of its site is published: its sheet says the rest from then on.
const BASE: &str = "*{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif}img{max-width:100%}.w-inline-block{display:inline-block}.w-form-done,.w-form-fail,.w-dropdown-list{display:none}";
