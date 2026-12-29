// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Where each element of a page of the shop comes from. Shopify only says which section is which: inside, an element is
//! known by what it says or shows, when a single setting, or a single field of the product, says or shows just that.
//! Where two could, nothing is said: a wrong answer would change another button than the one a person points at.
use super::content::Read;
use super::theme::{self, ITEM, Seen, Spot};
use super::value::Kind;
use crate::model::{FIELD, FROM};
use crate::tree::{BLOCKS, Tree, attributes};
use crate::{Money, one_line, plain, s};
use std::collections::{BTreeMap, BTreeSet};

impl Tree<'_> {
    /// The addresses of the products it links to.
    pub fn products(&self) -> BTreeSet<String> {
        (1..self.all.len()).filter_map(|n| self.product(n)).collect()
    }
    fn product(&self, n: usize) -> Option<String> {
        if self.all[n].tag != "a" {
            return None;
        }
        let to = path(&self.attr(n, "href")?);
        let after = to.rsplit_once("/products/")?.1;
        (!after.is_empty() && !after.contains('/')).then(|| after.into())
    }
}
/// Where an address goes on the site: `/collections/all`.
fn path(a: &str) -> String {
    let a = a.trim();
    let a = match a.split_once("://") {
        Some(("shopify", rest)) => format!("/{rest}"),
        Some((_, rest)) => rest.find('/').map_or("/".into(), |i| rest[i..].to_string()),
        None => a.into(),
    };
    let a = a.split(['?', '#']).next().unwrap_or_default().trim_end_matches('/');
    if a.is_empty() { "/".into() } else { a.into() }
}

/// A product shown on a page that is not its own.
#[derive(Clone, Debug, Default)]
pub struct Card {
    pub id: String,
    pub title: String,
    pub price: Option<Money>,
    pub picture: String,
}
/// What is known of a page before it is read.
#[derive(Default)]
pub struct Known<'a> {
    /// Each file the page can be made of, as it is live, and its sections and blocks.
    pub files: Vec<(&'a Read, Vec<Spot>)>,
    /// The content the page is about.
    pub own: Option<&'a Read>,
    pub cards: BTreeMap<String, Card>,
}
#[derive(Debug, Default)]
pub struct Found {
    /// By item, by place.
    pub seen: BTreeMap<String, BTreeMap<String, Seen>>,
    /// The files that make this page.
    pub files: BTreeSet<String>,
    from: BTreeMap<usize, String>,
    field: BTreeMap<usize, String>,
    /// Each section: its element, its file (nothing when the theme is not known), its key.
    sections: Vec<(usize, String, String)>,
    /// The sections and the blocks that have an element of their own.
    boxes: Vec<Boxed>,
}
#[derive(Debug)]
struct Boxed {
    n: usize,
    /// What holds it, as its element would say: `theme:templates/index.json@hero`.
    group: String,
    key: String,
}

pub fn find(t: &Tree, known: &Known) -> Found {
    let mut out = Found::default();
    for n in 1..t.all.len() {
        let Some(id) = t.attr(n, "id").filter(|i| i.starts_with("shopify-section-")) else { continue };
        let id = id.trim_start_matches("shopify-section-");
        // `template--123__hero`, `sections--123__header`, or the name of one the code of the theme calls.
        let (kind, key) = id.split_once("__").unwrap_or(("", id));
        let group = t.classes(n).iter().find_map(|c| c.strip_prefix("shopify-section-group-").map(|g| format!("{ITEM}sections/{g}.json")));
        let file = known.files.iter().find(|(r, all)| {
            let right = if let Some(g) = &group { r.id == *g } else if kind.starts_with("template") { r.id.starts_with("theme:templates/") } else { r.id.ends_with(theme::DATA) };
            right && all.iter().any(|s| s.at == key)
        });
        if file.is_none() {
            // Its settings cannot be changed; the products it shows still can.
            out.sections.push((n, String::new(), key.into()))
        }
        if let Some((r, spots)) = file {
            out.files.insert(r.id.clone());
            out.sections.push((n, r.id.clone(), key.into()));
            out.boxes.push(Boxed { n, group: format!("{}@", r.id), key: key.into() });
            out.from.insert(n, format!("{}@{key}", r.id));
            section(t, n, r, spots, key, known.own, &mut out);
        }
    }
    // Contents come after: a word someone chose for this page is that word, even when it is the name of the product.
    for (n, file, _) in out.sections.clone() {
        let main = file.starts_with("theme:templates/") || file.is_empty() && t.attr(n, "id").is_some_and(|i| i.starts_with("shopify-section-template"));
        if let Some(own) = known.own.filter(|_| main) {
            about(t, n, own, &mut out)
        }
        cards(t, n, known, &mut out)
    }
    for i in 0..out.sections.len() {
        let (n, file, key) = out.sections[i].clone();
        if file.is_empty() {
            continue;
        }
        // The section itself is the box it draws: Shopify's own around it has no name a theme can give.
        if let Some(first) = t.all[n].below.iter().find(|c| !matches!(t.all[**c].tag.as_str(), "style" | "script" | "link" | "noscript" | "template")) {
            let css = called(t, n, &[*first]);
            out.seen.entry(file).or_default().insert(key, Seen { css, ..Seen::default() });
        }
    }
    out
}
/// The elements that say exactly this: the innermost ones, but for the marks these words have of their own.
fn saying(t: &Tree, top: usize, words: &str, marks: &[String]) -> Vec<usize> {
    let mut out: Vec<usize> = vec![];
    for n in t.within(top).skip(1) {
        if t.says(n) == words && !t.all[n].below.iter().any(|c| t.says(*c) == words) {
            let mut up = t.over(n, top).take_while(|m| *m != top && t.says(*m) == words && marks.contains(&t.all[*m].tag)).last().unwrap_or(n);
            up = boxed(t, top, up, marks);
            if !out.contains(&up) {
                out.push(up)
            }
        }
    }
    out
}
/// Paragraphs are in something: that is where they are written.
fn boxed(t: &Tree, top: usize, n: usize, marks: &[String]) -> usize {
    let over = t.all[n].up;
    let own = marks.first().is_some_and(|m| BLOCKS.contains(&m.as_str()) && *m == t.all[n].tag);
    if own && over != top && t.says(over) == t.says(n) { over } else { n }
}
fn tags(html: &str) -> Vec<String> {
    html.split('<').skip(1).map(|t| t.chars().take_while(char::is_ascii_alphanumeric).collect::<String>().to_ascii_lowercase()).filter(|t| !t.is_empty()).collect()
}
/// The name of the picture an element shows.
fn shows(t: &Tree, n: usize) -> Vec<String> {
    let names = |a: String| a.split([' ', ',', '(', ')', '\'', '"']).filter_map(|u| Some(u.split(['?', '#']).next()?.rsplit_once('/')?.1.to_string())).filter(|f| f.contains('.')).collect::<Vec<_>>();
    match t.all[n].tag.as_str() {
        "img" => ["src", "srcset", "data-src", "data-srcset"].iter().filter_map(|a| t.attr(n, a)).flat_map(names).collect(),
        _ => t.attr(n, "style").filter(|s| s.contains("url(")).map(names).unwrap_or_default(),
    }
}
/// The name of a setting, and the elements that may be its own.
type Setting = (String, Vec<usize>);
/// Gives each setting its elements, when there is no doubt.
fn section(t: &Tree, top: usize, r: &Read, spots: &[Spot], key: &str, own: Option<&Read>, out: &mut Found) {
    let mine: Vec<&Spot> = spots.iter().filter(|s| !s.off && (s.at == key || s.at.strip_prefix(key).is_some_and(|r| r.starts_with('.')))).collect();
    // What each one says or shows, and which settings do.
    let mut by: BTreeMap<(usize, bool, String), Vec<Setting>> = BTreeMap::new();
    let homes = homes(t, top, &mine);
    // The settings that only show a field, and which.
    let mut shown: BTreeMap<String, String> = BTreeMap::new();
    for spot in &mine {
        // Those of a block in it, and not in a block it holds.
        let home = homes.get(&spot.at).copied();
        let inner: Vec<usize> = homes.iter().filter(|h| *h.0 != spot.at && !spot.at.starts_with(&format!("{}.", h.0))).map(|h| *h.1).collect();
        let near = |n: &usize| home.is_none_or(|h| t.within(h).contains(n)) && !inner.iter().any(|i| t.within(*i).contains(n));
        for rule in spot.rules.as_array().into_iter().flatten() {
            let id = format!("{}/{}", spot.at, s(&rule["id"]));
            let Some(e) = r.entry(&id) else { continue };
            let raw = s(&e.raw);
            if raw.trim().is_empty() || rule["type"] == "liquid" {
                continue;
            }
            let (words, found): (String, Vec<usize>) = match e.kind {
                Kind::Text | Kind::Html if theme::dynamic(&e.raw) => {
                    // One that only shows a field says what the content of this page has there.
                    if let Some(of) = theme::source(&raw) {
                        let own = own.filter(|o| theme::is_of(&of, &o.id));
                        let f = theme::field_of(&of);
                        let said = own.and_then(|o| o.entry(&f)).filter(|e| matches!(e.kind, Kind::Text | Kind::Html)).map(|e| s(&e.raw)).unwrap_or_default();
                        let mut words = one_line(&plain(&said));
                        // Of something else than this page: it is all its block says, when that is the one thing it can say.
                        let only = || r.entries.iter().filter(|e| e.field.id.starts_with(&format!("{}/", spot.at)) && matches!(e.kind, Kind::Text | Kind::Html)).count() == 1;
                        if let Some(h) = home.filter(|_| words.is_empty() && only()) {
                            words = t.says(h).into()
                        }
                        let all = if words.is_empty() { vec![] } else { saying(t, top, &words, &tags(&(said + &raw))) };
                        if let (Some(o), false) = (own, all.is_empty()) {
                            shown.insert(id.clone(), format!("{}#{f}", o.id));
                        }
                        if !words.is_empty() {
                            by.entry((home.unwrap_or(top), false, words)).or_default().push((id, all.into_iter().filter(&near).collect()))
                        }
                        continue;
                    }
                    // Known by the words around what comes from elsewhere, if there are any.
                    let bare = one_line(&plain(&raw));
                    let some: Vec<usize> = t.within(top).skip(1).filter(|n| !t.says(*n).is_empty() && theme::kept(&raw, t.says(*n), t.says(*n)).is_some()).collect();
                    let deep: Vec<usize> = some.iter().filter(|n| !t.all[**n].below.iter().any(|c| some.contains(c))).map(|n| boxed(t, top, *n, &tags(&raw))).collect();
                    (bare, deep)
                }
                Kind::Text | Kind::Html => {
                    let words = one_line(&plain(&raw));
                    let found = saying(t, top, &words, &tags(&raw));
                    (words, found)
                }
                Kind::File => {
                    let name = raw.rsplit('/').next().unwrap_or_default().to_string();
                    let found = t.within(top).skip(1).filter(|n| shows(t, *n).contains(&name)).collect();
                    (name, found)
                }
                _ => continue,
            };
            if !words.is_empty() {
                by.entry((home.unwrap_or(top), e.kind == Kind::File, words)).or_default().push((id, found.into_iter().filter(&near).collect()))
            }
        }
    }
    for (_, all) in by {
        let found = &all[0].1;
        let last = |id: &str| id.rsplit('/').next().unwrap_or_default().to_string();
        let sure: Vec<Setting> = if all.len() == 1 {
            all.clone()
        } else if found.len() == all.len() && all.iter().all(|a| last(&a.0) == last(&all[0].0)) {
            // The same words in as many blocks, drawn one after the other: each is in its place.
            all.iter().zip(found).map(|(a, n)| (a.0.clone(), vec![*n])).collect()
        } else {
            continue;
        };
        for (id, found) in sure.into_iter().filter(|a| !a.1.is_empty()) {
            for n in &found {
                out.from.insert(*n, format!("{}@{id}", r.id));
                if let Some(f) = shown.get(&id) {
                    out.field.insert(*n, f.clone());
                }
            }
            let link = found.first().and_then(|n| link(t, top, *n, r, &mine, &id));
            let one = Seen { words: t.says(found[0]).into(), link, css: called(t, top, &found) };
            out.seen.entry(r.id.clone()).or_default().insert(id, one);
        }
    }
    blocks(t, top, r, &mine, &homes, out)
}
/// The blocks whose element says their name, as themes write it in the class or the number of one: it ends with that of
/// the block in its file, after a code of Shopify's.
fn homes(t: &Tree, top: usize, mine: &[&Spot]) -> BTreeMap<String, usize> {
    let mut out = BTreeMap::new();
    let last = |s: &Spot| s.at.rsplit('.').next().unwrap_or_default().to_string();
    let names: Vec<(usize, String)> = t.within(top).skip(1).flat_map(|n| t.classes(n).into_iter().chain(t.attr(n, "id")).filter(|c| c.contains("__")).map(move |c| (n, c))).collect();
    for spot in mine.iter().filter(|s| s.at.contains('.')) {
        let key = last(spot);
        if mine.iter().filter(|s| last(s) == key).count() > 1 {
            continue;
        }
        let end = format!("__{key}");
        let its: Vec<usize> = names.iter().filter(|n| n.1.ends_with(&end)).map(|n| n.0).collect();
        // Drawn twice, for two sizes of screen: none of them is its place.
        if let Some(first) = its.first().filter(|f| its.iter().all(|n| t.within(**f).contains(n))) {
            out.insert(spot.at.clone(), *first);
        }
    }
    out
}
/// The element of each block: the one that says its name, or the largest one that only holds what that block says.
fn blocks(t: &Tree, top: usize, r: &Read, mine: &[&Spot], homes: &BTreeMap<String, usize>, out: &mut Found) {
    let start = format!("{}@", r.id);
    let marked: Vec<(usize, String)> = t.within(top).skip(1).filter_map(|n| Some((n, out.from.get(&n)?.strip_prefix(&start)?.to_string()))).collect();
    for spot in mine.iter().filter(|s| s.at.contains('.')) {
        let is = |at: &str| at.strip_prefix(spot.at.as_str()).is_some_and(|r| r.starts_with(['.', '/']));
        let (its, others): (Vec<_>, Vec<_>) = marked.iter().partition(|m| is(&m.1));
        let all = |n: usize| its.iter().all(|m| t.within(n).contains(&m.0));
        let alone = |n: usize| !others.iter().any(|m| t.within(n).contains(&m.0));
        let home = homes.get(&spot.at).copied();
        let least = || its.first().and_then(|m| t.over(m.0, top).find(|n| all(*n))).filter(|n| *n != top && alone(*n));
        let Some(mut n) = home.or_else(least) else { continue };
        // Up to where another begins; one that is alone in its section stays as small as it is.
        while home.is_none() && !others.is_empty() && t.all[n].up != top && alone(t.all[n].up) {
            n = t.all[n].up
        }
        let (up, key) = spot.at.rsplit_once('.').unwrap_or_default();
        out.boxes.push(Boxed { n, group: format!("{start}{up}"), key: key.into() });
        out.from.entry(n).or_insert_with(|| format!("{start}{}", spot.at));
        out.seen.entry(r.id.clone()).or_default().insert(spot.at.clone(), Seen { css: called(t, top, &[n]), ..Seen::default() });
    }
}
/// The setting that is where this element goes.
fn link(t: &Tree, top: usize, n: usize, r: &Read, mine: &[&Spot], id: &str) -> Option<String> {
    let a = t.over(n, top).find(|m| t.all[*m].tag == "a" || t.attr(*m, "role").as_deref() == Some("link"))?;
    let (at, key) = id.split_once('/')?;
    let spot = mine.iter().find(|s| s.at == at)?;
    let all: Vec<String> = spot.rules.as_array()?.iter().filter(|r| r["type"] == "url").map(|r| s(&r["id"])).collect();
    let to = t.attr(a, "href").map(|h| path(&h));
    let same: Vec<&String> = all.iter().filter(|u| r.entry(&format!("{at}/{u}")).is_some_and(|e| !s(&e.raw).is_empty() && Some(path(&s(&e.raw))) == to)).collect();
    let one = match (same.as_slice(), all.as_slice()) {
        ([one], _) => Some((*one).clone()),
        // `button_label_2` goes where `button_link_2` says.
        _ if key.contains("label") && all.contains(&key.replace("label", "link")) => Some(key.replace("label", "link")),
        ([], [one]) => Some(one.clone()),
        _ => None,
    }?;
    Some(format!("{at}/{one}"))
}
/// The fields of the content a page is about.
fn about(t: &Tree, top: usize, own: &Read, out: &mut Found) {
    let words = |id: &str| own.entry(id).filter(|e| matches!(e.kind, Kind::Text | Kind::Html)).map(|e| s(&e.raw)).unwrap_or_default();
    let title = one_line(&plain(&words("title")));
    let handle = own.entry("handle").map(|e| s(&e.raw)).unwrap_or_default();
    // Inside a link to something else, the same words are about that.
    let free = |n: &usize| !t.over(*n, top).any(|m| t.product(m).is_some_and(|h| h != handle));
    let titles: Vec<usize> = if title.is_empty() { vec![] } else { saying(t, top, &title, &[]).into_iter().filter(free).collect() };
    let mut give = |n: usize, field: &str| {
        if !out.from.contains_key(&n) {
            out.field.entry(n).or_insert(format!("{}#{field}", own.id));
        }
    };
    for n in &titles {
        give(*n, "title")
    }
    for id in ["body", "summary"] {
        let html = words(id);
        let said = one_line(&plain(&html));
        if !said.is_empty() {
            for n in saying(t, top, &said, &tags(&html)).into_iter().filter(free) {
                give(n, id)
            }
        }
    }
    // A price only belongs to it where its name is.
    if titles.is_empty() {
        return;
    }
    for id in ["price", "before"] {
        // Its variants have them when it is sold in several forms: the page opens on one, and says it is there.
        let one = match own.entry(id) {
            Some(e) => if let Kind::Price(currency) = &e.kind { Money::read(&s(&e.raw), currency) } else { None },
            None => own.variants.iter().find_map(|v| if id == "price" { v.price.clone() } else { v.before.clone() }),
        };
        if let Some(m) = one {
            for n in priced(t, top, &m).into_iter().filter(free) {
                give(n, id)
            }
        }
    }
    let field = if own.entry("pictures").is_some() { "pictures" } else { "picture" };
    let names: Vec<String> = own.about.values().map(|a| &a.address).chain(own.entry("picture").and_then(|e| e.raw["url"].as_str().map(String::from)).as_ref()).filter_map(|a| Some(a.split('?').next()?.rsplit('/').next()?.to_string())).filter(|n| !n.is_empty()).collect();
    if own.entry(field).is_some() {
        for n in t.within(top).skip(1).filter(|n| shows(t, *n).iter().any(|s| names.contains(s))).filter(free).collect::<Vec<_>>() {
            give(n, field)
        }
    }
}
/// The innermost elements that say this price and nothing else.
fn priced(t: &Tree, top: usize, m: &Money) -> Vec<usize> {
    let is = |n: usize| {
        crate::money::says(t.says(n), m)
    };
    t.within(top).skip(1).filter(|n| is(*n) && !t.all[*n].below.iter().any(|c| is(*c))).collect()
}
/// The products a section shows, each in the box that only speaks of it.
fn cards(t: &Tree, top: usize, known: &Known, out: &mut Found) {
    let links: Vec<(usize, String)> = t.within(top).filter_map(|n| Some((n, t.product(n)?))).collect();
    let mine = known.own.and_then(|o| o.entry("handle")).map(|e| s(&e.raw)).filter(|_| known.own.is_some_and(|o| o.list == "product"));
    let mut done: BTreeSet<usize> = BTreeSet::new();
    for (n, handle) in links.iter().filter(|l| Some(&l.1) != mine.as_ref()) {
        let Some(card) = known.cards.get(handle) else { continue };
        let alone = |m: usize| links.iter().filter(|(l, _)| t.within(m).contains(l)).all(|(_, h)| h == handle);
        let bx = t.over(*n, top).take_while(|m| *m != top && alone(*m)).last().unwrap_or(*n);
        if !done.insert(bx) {
            continue;
        }
        let title = one_line(&card.title);
        let mut all: Vec<(usize, &str)> = if title.is_empty() { vec![] } else { saying(t, bx, &title, &[]).into_iter().map(|n| (n, "title")).collect() };
        // The link itself can be all there is.
        if all.is_empty() && t.says(bx) == title {
            all.push((bx, "title"))
        }
        if let Some(p) = &card.price {
            all.extend(priced(t, bx, p).into_iter().map(|n| (n, "price")))
        }
        let picture = card.picture.split('?').next().unwrap_or_default().rsplit('/').next().unwrap_or_default();
        if !picture.is_empty() {
            all.extend(t.within(bx).filter(|n| shows(t, *n).iter().any(|s| s == picture)).map(|n| (n, "pictures")))
        }
        for (n, field) in all {
            if !out.from.contains_key(&n) {
                out.field.entry(n).or_insert(format!("{}#{field}", card.id));
            }
        }
    }
}
/// How CSS calls these elements in their section, and no other there.
fn called(t: &Tree, top: usize, these: &[usize]) -> String {
    let good = |c: &String| !c.is_empty() && c.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') && !c.starts_with(|c: char| c.is_ascii_digit() || c == '-') && !c.contains("shopify");
    let same = |tag: &str, classes: &[String]| t.within(top).skip(1).filter(|n| t.all[*n].tag == tag && classes.iter().all(|c| t.classes(*n).contains(c))).collect::<Vec<_>>();
    let Some(first) = these.first() else { return String::new() };
    let tag = &t.all[*first].tag;
    let mut classes: Vec<String> = t.classes(*first).into_iter().filter(good).collect();
    // Those a script puts and takes away come last.
    classes.sort_by_key(|c| c.starts_with("is-") || c.contains("animate") || c.contains("trigger"));
    let mut tries: Vec<Vec<String>> = classes.iter().map(|c| vec![c.clone()]).collect();
    tries.push(vec![]);
    tries.push(classes.iter().filter(|c| !c.contains("animate") && !c.contains("trigger")).cloned().collect());
    for c in tries {
        if same(tag, &c) == these {
            return format!("{tag}{}", c.iter().map(|c| format!(".{c}")).collect::<String>());
        }
    }
    if these.len() > 1 {
        return String::new();
    }
    // By its place, from the box of the section down.
    let mut way: Vec<String> = t.over(*first, top).take_while(|n| *n != top).map(|n| format!("{}:nth-child({})", t.all[n].tag, 1 + t.all[t.all[n].up].below.iter().position(|c| *c == n).unwrap_or(0))).collect();
    way.reverse();
    way.join(" > ")
}

/// What waits for a page, for it to be drawn as it will be. Each is called as the element says where it comes from:
/// `theme:templates/index.json@hero/title`, `gid://shopify/Product/1#title`.
#[derive(Default)]
pub struct Wait {
    /// New words, as HTML.
    pub words: BTreeMap<String, String>,
    /// Another price, to write as the page writes the one it has.
    pub prices: BTreeMap<String, Money>,
    /// New pictures; in a list of pictures, `|` then the file name of the one that was in this place follows.
    pub pictures: BTreeMap<String, String>,
    pub links: BTreeMap<String, String>,
    /// What a section or a block has inside, in its new order: which one of the live page each is like, or how a new
    /// one is drawn. Its name is that of the section or block, and nothing after `@` for the whole file.
    pub order: BTreeMap<String, Vec<(String, Like)>>,
    /// By file and section.
    pub css: BTreeMap<(String, String), serde_json::Value>,
}
pub enum Like {
    One(String),
    New(String),
}
/// The page with the origin of its elements, and with what waits.
pub fn drawn(t: &Tree, found: &Found, with: &Wait) -> String {
    let mut out = String::with_capacity(t.html.len() + 4096);
    let pen = Pen { t, found, with };
    pen.inside(0, &[], &mut out);
    let mut css = String::new();
    for ((file, key), rules) in &with.css {
        let group = format!("{file}@");
        let of = with.order.get(&group).into_iter().flatten().find_map(|(k, l)| if let Like::One(of) = l { (k == key && of != key).then_some(of) } else { None });
        if let Some(b) = of.and_then(|of| found.boxes.iter().find(|b| b.group == group && b.key == *of)) {
            css += &pen.id(b, key).map(|i| theme::scoped(rules, &format!("shopify-section-{}", i.1))).unwrap_or_default()
        } else if let Some((n, ..)) = found.sections.iter().find(|s| s.1 == *file && s.2 == *key) {
            css += &theme::scoped(rules, &t.attr(*n, "id").unwrap_or_default())
        }
    }
    if !css.is_empty() {
        let at = find_last(&out, "</body").unwrap_or(out.len());
        out.insert_str(at, &format!("<style>{}</style>", css.replace('<', "")))
    }
    out
}
fn find_last(t: &str, what: &str) -> Option<usize> {
    t.as_bytes().windows(what.len()).rposition(|w| w.eq_ignore_ascii_case(what.as_bytes()))
}
/// The name of an element drawn for another section or block than its own.
fn renamed(of: &str, names: &[(String, String)]) -> String {
    let mut of = of.to_string();
    for (was, is) in names {
        if let Some(rest) = of.strip_prefix(was.as_str()).filter(|r| r.is_empty() || r.starts_with(['.', '/'])) {
            of = format!("{is}{rest}")
        }
    }
    of
}
struct Pen<'a> {
    t: &'a Tree<'a>,
    found: &'a Found,
    with: &'a Wait,
}
impl Pen<'_> {
    fn inside(&self, n: usize, names: &[(String, String)], out: &mut String) {
        let node = &self.t.all[n];
        let mut at = node.inner.start;
        let here: Vec<(&Boxed, String)> = self.found.boxes.iter().filter(|b| self.t.all[b.n].up == n).map(|b| (b, renamed(&b.group, names))).filter(|b| self.with.order.contains_key(&b.1)).collect();
        let mut done = BTreeSet::new();
        for c in &node.below {
            let child = &self.t.all[*c];
            // What was badly closed is written once.
            if child.open.start < at {
                continue;
            }
            out.push_str(&self.t.html[at..child.open.start]);
            at = child.end;
            let Some((_, group)) = here.iter().find(|b| b.0.n == *c) else {
                self.whole(*c, names, out);
                continue;
            };
            // All of them where the first one was: the others are among them.
            if !done.insert(group.clone()) {
                continue;
            }
            for (key, like) in &self.with.order[group] {
                match like {
                    Like::New(html) => out.push_str(html),
                    Like::One(of) => {
                        if let Some((b, _)) = here.iter().find(|b| b.1 == *group && b.0.key == *of) {
                            let mut names = names.to_vec();
                            if key != of {
                                let dot = if group.ends_with('@') { "" } else { "." };
                                names.push((format!("{group}{dot}{of}"), format!("{group}{dot}{key}")))
                            }
                            let mut one = String::new();
                            self.whole(b.n, &names, &mut one);
                            // Its styles are written for its own name.
                            if key != of
                                && let Some((was, is)) = self.id(b, key)
                            {
                                one = one.replace(&was, &is)
                            }
                            out.push_str(&one)
                        }
                    }
                }
            }
        }
        out.push_str(&self.t.html[at..node.inner.end.max(at)])
    }
    /// The name a section has on the page, and that of a copy of it.
    fn id(&self, b: &Boxed, key: &str) -> Option<(String, String)> {
        let id = self.t.attr(b.n, "id")?;
        let was = id.strip_prefix("shopify-section-")?;
        Some((was.into(), format!("{}{key}", was.strip_suffix(b.key.as_str())?)))
    }
    fn whole(&self, n: usize, names: &[(String, String)], out: &mut String) {
        let node = &self.t.all[n];
        let open = &self.t.html[node.open.clone()];
        let from = self.found.from.get(&n).map(|f| renamed(f, names));
        let field = self.found.field.get(&n);
        let both = || from.iter().chain(field);
        let picture = both().find_map(|f| self.with.pictures.get(f).or_else(|| shows(self.t, n).iter().find_map(|s| self.with.pictures.get(&format!("{f}|{s}")))));
        // Themes draw no element for words or a picture that are not there.
        if from.as_ref().is_some_and(|f| [&self.with.words, &self.with.pictures].iter().any(|w| w.get(f).is_some_and(String::is_empty))) {
            return;
        }
        let link = from.as_ref().and_then(|f| self.with.links.get(f)).filter(|_| node.tag == "a").or_else(|| self.link(n, names));
        if from.is_none() && field.is_none() && link.is_none() {
            out.push_str(open)
        } else {
            let mut said = String::new();
            // Its own but those that change: only Kalka says where something comes from.
            let gone = |a: &str| a == FROM || a == FIELD || picture.is_some() && matches!(a, "src" | "srcset" | "data-src" | "data-srcset" | "sizes") || link.is_some() && a == "href";
            let mut all: Vec<(String, String)> = attributes(open).into_iter().filter(|a| !gone(&a.0)).map(|(n, v)| (n, open[v].replace('"', "&quot;"))).collect();
            if let Some(f) = &from {
                all.push((FROM.into(), quoted(f)))
            }
            if let Some(f) = field {
                all.push((FIELD.into(), quoted(f)))
            }
            if let Some(p) = picture {
                if node.tag == "img" {
                    all.push(("src".into(), quoted(p)))
                } else {
                    all.retain(|a| a.0 != "style" || !a.1.contains("url("));
                    all.push(("style".into(), quoted(&format!("background-image: url('{p}')"))))
                }
            }
            if let Some(l) = link {
                all.push(("href".into(), quoted(&path(l))))
            }
            for (name, v) in all {
                // One without a value stays so.
                said += &if v.is_empty() && !open.contains(&format!("{name}=")) { format!(" {name}") } else { format!(" {name}=\"{v}\"") }
            }
            out.push_str(&format!("<{}{said}>", node.tag))
        }
        if node.inner.is_empty() && node.end == node.open.end {
            return;
        }
        match both().find_map(|f| self.with.words.get(f).cloned().or_else(|| Some(quoted(&crate::money::instead(self.t.says(n), self.with.prices.get(f)?))))) {
            // The drawing beside them, in a button, stays.
            Some(w) if self.t.within(n).skip(1).any(|m| matches!(self.t.all[m].tag.as_str(), "svg" | "img")) => self.beside(n, &w, out),
            // Lines the theme cuts in as many boxes: these words are one.
            Some(w) if !w.contains('<') && self.lines(n) => {
                let first = &self.t.all[node.below[0]];
                out.push_str(&self.t.html[first.open.clone()]);
                out.push_str(&w);
                out.push_str(&format!("</{}>", first.tag))
            }
            // A paragraph drawn without a box of its own holds no other.
            Some(w) => out.push_str(w.trim().strip_prefix(&format!("<{}>", node.tag)).and_then(|r| r.strip_suffix(&format!("</{}>", node.tag))).filter(|r| BLOCKS.contains(&node.tag.as_str()) && !r.contains(&format!("</{}>", node.tag))).unwrap_or(&w)),
            None => self.inside(n, names, out),
        }
        out.push_str(&self.t.html[node.inner.end.min(node.end)..node.end])
    }
    /// Whether all an element says is in several boxes alike, one for each line.
    fn lines(&self, n: usize) -> bool {
        let below: Vec<usize> = self.t.all[n].below.iter().copied().filter(|c| self.t.all[*c].tag != "br").collect();
        let own: String = below.iter().map(|c| self.t.says(*c)).collect::<Vec<_>>().join(" ");
        below.len() > 1 && below.iter().all(|c| self.t.all[*c].tag == "span" && self.t.classes(*c) == self.t.classes(below[0])) && own.split_whitespace().eq(self.t.says(n).split_whitespace())
    }
    /// Other words in an element, which keeps all it has that says nothing.
    fn beside(&self, n: usize, words: &str, out: &mut String) {
        let node = &self.t.all[n];
        let (mut at, mut words) = (node.inner.start, Some(words));
        let mut text = |t: &str, out: &mut String| if t.trim().is_empty() { out.push_str(t) } else if let Some(w) = words.take() { out.push_str(w) };
        for c in node.below.iter().map(|c| (&self.t.all[*c], *c)).filter(|c| c.0.open.start >= node.inner.start) {
            text(&self.t.html[at..c.0.open.start.max(at)], out);
            if self.t.says(c.1).is_empty() { out.push_str(&self.t.html[c.0.open.start..c.0.end]) } else { text("x", out) }
            at = c.0.end
        }
        text(&self.t.html[at..node.inner.end.max(at)], out)
    }
    /// The words are often in a box inside the link.
    fn link(&self, n: usize, names: &[(String, String)]) -> Option<&String> {
        if self.t.all[n].tag != "a" || self.with.links.is_empty() {
            return None;
        }
        self.t.within(n).skip(1).find_map(|m| self.with.links.get(&renamed(self.found.from.get(&m)?, names)))
    }
}
pub fn quoted(t: &str) -> String {
    t.replace('&', "&amp;").replace('"', "&quot;").replace('<', "&lt;").replace('>', "&gt;")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shopify::theme::Kinds;
    use serde_json::{json, Value as Json};

    fn index(tree: &Json) -> (Read, Vec<Spot>) {
        let mut k = Kinds::default();
        k.learn("sections/row.liquid", r#"{% schema %}{ "name": "Row", "settings": [{ "type": "text", "id": "title" }, { "type": "richtext", "id": "text" }], "blocks": [{ "type": "card", "settings": [{ "type": "text", "id": "title" }, { "type": "text", "id": "label" }, { "type": "url", "id": "link" }] }] }{% endschema %}"#);
        (theme::read(&k, "templates/index.json", tree, &[], "https://a.b"), theme::spots(&k, "templates/index.json", tree))
    }
    fn found(html: &str, tree: &Json) -> BTreeMap<String, String> {
        let (r, spots) = index(tree);
        let t = Tree::read(html);
        let f = find(&t, &Known { files: vec![(&r, spots)], ..Known::default() });
        f.from.into_iter().map(|(n, at)| (at.rsplit('@').next().unwrap().to_string(), t.all[n].tag.clone())).collect()
    }
    /// A section around what it draws.
    fn row(inner: &str) -> String {
        format!("<body><div id=\"shopify-section-template--9__one\" class=\"shopify-section\">{inner}</div></body>")
    }

    #[test]
    fn a_page_no_browser_would_love_is_read() {
        let tree = json!({ "sections": { "one": { "type": "row", "settings": { "title": "Fish & chips", "text": "<p>One</p><p>Two</p>" } } }, "order": ["one"] });
        for html in [
            // Nothing closes the paragraphs, a tag is in capitals, an attribute holds one, a script says the same words.
            "<!-- <h2>Fish & chips</h2> --><script>'<h2>Fish &amp; chips</h2>'</script><H2 title='a > b'>Fish &amp; chips</H2><div><p>One<p>Two</div>",
            "<template><h2>Fish</h2></template><h2>\n Fish\n  &#38; chips </h2><div><p>One</p>\n\n<p>Two</p></div></div></section>",
            "<h2>Fish &amp; <em>chips</em></h2><img src=x><br><div data-a=<p><p>One</p><p>Two</p></div>",
        ] {
            let f = found(&row(html), &tree);
            assert_eq!((f.get("one/title").map(String::as_str), f.get("one/text").map(String::as_str)), (Some("h2"), Some("div")), "{html}\n{f:?}");
        }
        for html in ["", "<", "<div", "<div id=\"shopify-section-template--9__one", "</div></div>", "<div id='shopify-section-template--9__one'><p>é", "<style>", "<!--"] {
            found(html, &tree);
        }
    }
    #[test]
    fn a_doubt_gives_no_mark() {
        let two = json!({ "sections": { "one": { "type": "row", "blocks": { "a": { "type": "card", "settings": { "title": "Buy", "label": "Buy" } } }, "block_order": ["a"], "settings": {} } }, "order": ["one"] });
        let f = found(&row("<div><h3>Buy</h3><a href=\"/\">Buy</a></div>"), &two);
        assert!(!f.contains_key("one.a/title") && !f.contains_key("one.a/label"), "{f:?}");
        // The same words in blocks that say their name.
        let rows = json!({ "sections": { "one": { "type": "row", "blocks": { "a": { "type": "card", "settings": { "title": "Buy" } }, "b": { "type": "card", "settings": { "title": "Buy" } } }, "block_order": ["b", "a"], "settings": {} } }, "order": ["one"] });
        let f = found(&row("<div id=\"x-Aq1__b\"><h3>Buy</h3></div><div id=\"x-Aq1__a\"><h4>Buy</h4></div>"), &rows);
        assert_eq!((f["one.b/title"].as_str(), f["one.a/title"].as_str()), ("h3", "h4"));
        // One of them is not drawn, and nothing says which.
        let f = found(&row("<div><h3>Buy</h3></div>"), &rows);
        assert!(!f.contains_key("one.b/title") && !f.contains_key("one.a/title"), "{f:?}");
    }
    #[test]
    fn a_large_page_does_not_wait() {
        let (mut sections, mut order, mut html) = (json!({}), vec![], String::from("<body>"));
        for i in 0..40 {
            let (mut blocks, mut inner) = (json!({}), String::new());
            for b in 0..25 {
                blocks[format!("b{b}")] = json!({ "type": "card", "settings": { "title": format!("Card {i} {b}"), "label": "See", "link": "/a" } });
                inner += &format!("<li id=\"k-Az__b{b}\"><div class=\"card\"><div><h3>Card {i} {b}</h3><a href=\"/a\">See</a></div></div></li>");
            }
            sections[format!("s{i}")] = json!({ "type": "row", "settings": { "title": format!("Row {i}") }, "blocks": blocks });
            order.push(format!("s{i}"));
            html += &format!("<div id=\"shopify-section-template--9__s{i}\" class=\"shopify-section\"><h2>Row {i}</h2><ul>{inner}</ul></div>")
        }
        let start = kalka_here::Instant::now();
        let f = found(&html, &json!({ "sections": sections, "order": order }));
        let took = start.elapsed();
        println!("{} marks in {took:?}", f.len());
        assert_eq!(f.len(), 40 * (2 + 25 * 3));
        assert!(took.as_millis() < 2000, "{took:?}");
    }
}
