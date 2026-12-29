// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A page of Webflow as its server tells it: its elements, the classes and the variables of its site. Each thing that
//! can change has a [`Key`], with a value one can read, set here, and compare: the changes that wait, those that are
//! published and those that are undone are all pairs of such values.
use crate::code::digest::xxh64;
use crate::model::{Size, State};
use crate::{one_line, s};
use kalka_style::color::Rgba;
use serde_json::{Value as Json, json};
use std::collections::{BTreeMap, BTreeSet};

/// What an element that is not at Webflow yet is called until it is.
pub const NEW: &str = "new-";
/// No page is as deep: what is below is left out.
const DEEP: usize = 200;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct El {
    pub id: String,
    pub kind: String,
    pub tag: String,
    pub classes: Vec<String>,
    pub attrs: Vec<(String, String)>,
    /// Those of a `String`.
    pub text: String,
    /// In the words of its raw settings, `{ mode, to }`; nothing when it has none.
    pub link: Json,
    pub asset: String,
    /// `None` for what its picture says of itself.
    pub alt: Option<String>,
    pub hidden: bool,
    /// The component it shows, and whether it is given anything of its own there.
    pub shows: Option<(String, String, bool)>,
    /// What its settings take from elsewhere, by their name.
    pub bound: BTreeMap<String, Json>,
    /// How many contents a list shows, and from where.
    pub list: Json,
    pub below: Vec<El>,
}
/// What only lives among words.
pub fn inline(kind: &str) -> bool {
    matches!(kind, "String" | "Strong" | "Emphasized" | "Superscript" | "Subscript" | "Span" | "")
}
impl El {
    pub fn read(v: &Json) -> El {
        El::deep(v, 0)
    }
    fn deep(v: &Json, at: usize) -> El {
        let set = &v["settings"];
        let i = &v["instanceDetails"];
        let tag = [&set["tag"], &set["block"]["tag"], &set["dom"]["tag"]].iter().find_map(|t| t.as_str()).unwrap_or_default();
        El {
            id: s(&v["id"]["element"]),
            kind: s(&v["type"]),
            tag: tag.into(),
            classes: v["styleNames"].as_array().into_iter().flatten().map(s).collect(),
            attrs: v["attributes"].as_object().into_iter().flatten().map(|(n, v)| (n.clone(), s(v))).collect(),
            text: s(&v["textContent"]),
            link: raw_link(&set["link"]),
            asset: s(&set["assetId"]),
            alt: set["altText"].as_str().map(Into::into),
            hidden: set["visibility"] == false,
            shows: i["id"].as_str().map(|c| (c.into(), s(&i["name"]), i["props"].as_array().into_iter().chain(i["slots"].as_array()).any(|a| !a.is_empty()))),
            bound: BTreeMap::new(),
            list: Json::Null,
            below: if at < DEEP { v["children"].as_array().into_iter().flatten().map(|c| El::deep(c, at + 1)).collect() } else { vec![] },
        }
    }
    pub fn is_new(&self) -> bool {
        self.id.starts_with(NEW)
    }
    /// It holds words and nothing else, so they are changed together. Links alone in a box are not: each is an element.
    pub fn is_words(&self) -> bool {
        let own = matches!(self.kind.as_str(), "Heading" | "Paragraph");
        !self.bound.contains_key("text") && !inline(&self.kind) && (own || self.below.iter().any(|b| b.kind == "String")) && self.below.iter().all(El::is_inline)
    }
    fn is_inline(&self) -> bool {
        (inline(&self.kind) || self.kind == "Link" && !self.below.is_empty()) && self.below.iter().all(El::is_inline)
    }
    pub fn find(&self, id: &str) -> Option<&El> {
        if self.id == id { Some(self) } else { self.below.iter().find_map(|b| b.find(id)) }
    }
    pub fn find_mut(&mut self, id: &str) -> Option<&mut El> {
        if self.id == id { Some(self) } else { self.below.iter_mut().find_map(|b| b.find_mut(id)) }
    }
    /// What holds this element, and its place there.
    pub fn over(&self, id: &str) -> Option<(&El, usize)> {
        match self.below.iter().position(|b| b.id == id) {
            Some(i) => Some((self, i)),
            None => self.below.iter().find_map(|b| b.over(id)),
        }
    }
    pub fn take(&mut self, id: &str) -> Option<El> {
        match self.below.iter().position(|b| b.id == id) {
            Some(i) => Some(self.below.remove(i)),
            None => self.below.iter_mut().find_map(|b| b.take(id)),
        }
    }
    /// It and all it holds, each with the ones over it, from the top.
    pub fn each<'e>(&'e self, up: &mut Vec<&'e El>, f: &mut dyn FnMut(&'e El, &[&'e El])) {
        f(self, up);
        up.push(self);
        for b in &self.below {
            b.each(up, f)
        }
        up.pop();
    }
    pub fn all(&self) -> Vec<&El> {
        let mut out = vec![];
        self.each(&mut vec![], &mut |e, _| out.push(e));
        out
    }
    /// Its words with their marks: a text, or `[kind, classes, link, words]`; two texts in a row are one.
    pub fn words(&self) -> Json {
        fn of(all: &[El]) -> Json {
            let mut out: Vec<Json> = vec![];
            for e in all {
                if e.kind == "String" {
                    match out.last_mut() {
                        Some(Json::String(t)) => t.push_str(&e.text),
                        _ if e.text.is_empty() => {}
                        _ => out.push(json!(e.text)),
                    }
                } else {
                    out.push(json!([e.kind, e.classes, e.link, of(&e.below)]))
                }
            }
            json!(out)
        }
        of(&self.below)
    }
    pub fn set_words(&mut self, w: &Json, new: &mut dyn FnMut() -> String) {
        self.below = w
            .as_array()
            .into_iter()
            .flatten()
            .map(|w| match w {
                Json::String(t) => El { id: new(), kind: "String".into(), text: t.clone(), ..El::default() },
                w => {
                    let mut e = El { id: new(), kind: s(&w[0]), classes: w[1].as_array().into_iter().flatten().map(s).collect(), link: w[2].clone(), ..El::default() };
                    e.set_words(&w[3], new);
                    e
                }
            })
            .collect()
    }
    /// The element as the book keeps it, for one that is to be made.
    pub fn kept(&self) -> Json {
        json!({ "id": self.id, "kind": self.kind, "tag": self.tag, "classes": self.classes, "attrs": self.attrs, "text": self.text, "link": self.link, "asset": self.asset, "alt": self.alt, "hidden": self.hidden,
            "shows": self.shows, "below": self.below.iter().map(El::kept).collect::<Vec<_>>() })
    }
    pub fn from_kept(v: &Json) -> El {
        let shows = &v["shows"];
        El {
            id: s(&v["id"]),
            kind: s(&v["kind"]),
            tag: s(&v["tag"]),
            classes: v["classes"].as_array().into_iter().flatten().map(s).collect(),
            attrs: v["attrs"].as_array().into_iter().flatten().map(|a| (s(&a[0]), s(&a[1]))).collect(),
            text: s(&v["text"]),
            link: v["link"].clone(),
            asset: s(&v["asset"]),
            alt: v["alt"].as_str().map(Into::into),
            hidden: v["hidden"] == true,
            shows: shows.is_array().then(|| (s(&shows[0]), s(&shows[1]), shows[2] == true)),
            below: v["below"].as_array().into_iter().flatten().map(El::from_kept).collect(),
            ..El::default()
        }
    }
    /// What it is, whoever it is: two elements made the same way are the same here.
    pub fn shape(&self) -> String {
        fn of(e: &El) -> Json {
            let words = e.is_words();
            let below = if words { json!(e.words()) } else { e.below.iter().map(of).collect() };
            let attrs: Vec<_> = e.attrs.iter().filter(|a| a.0 != "href" && a.0 != super::bring::MARK).collect();
            json!([e.kind, e.tag, e.classes, attrs, shown_link(&e.link), e.asset, e.hidden, below])
        }
        xxh64(of(self).to_string().as_bytes())
    }
}
/// The settings of a link from what the tree says of it, which leaves out what else they hold.
fn raw_link(v: &Json) -> Json {
    match v["linkType"].as_str() {
        None => Json::Null,
        Some("page") => json!({ "mode": "page", "to": { "pageId": v["pageId"] } }),
        Some("url") => json!({ "mode": "url", "to": v["href"].as_str().unwrap_or_default() }),
        Some(k) => json!({ "mode": k, "to": v[k].as_str().or(v["href"].as_str()).or(v["to"].as_str()) }),
    }
}
/// Where a link goes as one reads it; a page by its number, `page:…`, for whoever knows its address.
pub fn shown_link(v: &Json) -> String {
    let to = s(&v["to"]);
    match v["mode"].as_str() {
        Some("page") => format!("page:{}", s(&v["to"]["pageId"])),
        Some("email") if !to.starts_with("mailto:") => format!("mailto:{to}"),
        Some("phone") if !to.starts_with("tel:") => format!("tel:{to}"),
        Some("pageSection" | "element") => "#".into(),
        _ => to,
    }
}
/// What a name of a class becomes in the page.
pub fn slug(name: &str) -> String {
    name.trim().to_lowercase().chars().map(|c| if c.is_alphanumeric() || matches!(c, '-' | '_') { c } else { '-' }).collect()
}
/// Where in a class something is said: the width, the state, as Webflow calls them, and the property.
pub type Said = (String, String, String);
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Class {
    /// Its name after those of the classes it completes.
    pub path: Vec<String>,
    /// As CSS writes it: `.card.is-dark`.
    pub selector: String,
    /// It belongs to a shared library: its site only borrows it.
    pub borrowed: bool,
    pub says: BTreeMap<Said, String>,
}
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Var {
    pub id: String,
    pub of: String,
    pub name: String,
    pub kind: String,
    pub css: String,
    pub value: String,
}
/// The widths Webflow knows, in the order its sheets say them: its name, and what it is only for.
pub const WIDTHS: [(&str, &str); 7] = [("base", ""), ("large", "(min-width: 1280px)"), ("xl", "(min-width: 1440px)"), ("xxl", "(min-width: 1920px)"), ("medium", "(max-width: 991px)"), ("small", "(max-width: 767px)"), ("tiny", "(max-width: 479px)")];
pub const PSEUDOS: [&str; 15] = ["noPseudo", "nth-child(odd)", "nth-child(even)", "first-child", "last-child", "hover", "active", "visited", "focus", "focus-visible", "focus-within", "placeholder", "empty", "before", "after"];

pub fn place(size: Size, state: State) -> (&'static str, &'static str) {
    let w = match size {
        Size::All => "base",
        Size::Tablet => "medium",
        Size::Phone => "small",
    };
    let p = match state {
        State::Always => "noPseudo",
        State::Hover => "hover",
        State::Focus => "focus",
        State::Pressed => "active",
    };
    (w, p)
}
/// All that is read of a site to draw a page and change it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Now {
    /// The pages and the components, by what they are called.
    pub trees: BTreeMap<String, El>,
    pub classes: Vec<Class>,
    pub vars: Vec<Var>,
    /// The classes no one else knows yet: those of the changes that wait.
    pub fresh: BTreeSet<Vec<String>>,
    /// Elements to be made, until what holds them takes them.
    pub made: BTreeMap<String, El>,
    /// The pages of the site and where each is, `/about`.
    pub pages: BTreeMap<String, String>,
    /// The pictures of its library, by their number.
    pub assets: BTreeMap<String, String>,
    /// The fields of each list: their name in its contents, their number on a page, what they are called.
    pub fields: BTreeMap<String, Vec<(String, String, String)>>,
    /// Those of their numbers an element made of words can show.
    pub texts: BTreeSet<String>,
    /// What an element that shows a field says on this page.
    pub said: BTreeMap<String, String>,
}
/// One thing that can change.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Key {
    /// What a variable is worth.
    Color(String),
    /// A class there is or not.
    Class(Vec<String>),
    Look(Vec<String>, Said),
    /// An element to be made.
    New(String),
    /// What an element holds, in its order.
    Inside(String),
    Classes(String),
    Words(String),
    /// The field an element shows, or words of its own.
    Shows(String),
    Link(String),
    Picture(String),
    Many(String),
    Hidden(String),
}
impl Key {
    pub fn text(&self) -> String {
        match self {
            Key::Color(v) => json!(["color", v]),
            Key::Class(p) => json!(["class", p]),
            Key::Look(p, (w, st, n)) => json!(["look", p, w, st, n]),
            Key::New(e) => json!(["new", e]),
            Key::Inside(e) => json!(["inside", e]),
            Key::Classes(e) => json!(["classes", e]),
            Key::Words(e) => json!(["words", e]),
            Key::Shows(e) => json!(["shows", e]),
            Key::Link(e) => json!(["link", e]),
            Key::Picture(e) => json!(["picture", e]),
            Key::Many(e) => json!(["many", e]),
            Key::Hidden(e) => json!(["hidden", e]),
        }
        .to_string()
    }
    pub fn read(t: &str) -> Option<Key> {
        let v: Json = serde_json::from_str(t).ok()?;
        let one = || v[1].as_str().map(String::from);
        let path = || v[1].as_array().map(|p| p.iter().map(s).collect::<Vec<_>>());
        Some(match v[0].as_str()? {
            "color" => Key::Color(one()?),
            "class" => Key::Class(path()?),
            "look" => Key::Look(path()?, (s(&v[2]), s(&v[3]), s(&v[4]))),
            "new" => Key::New(one()?),
            "inside" => Key::Inside(one()?),
            "classes" => Key::Classes(one()?),
            "words" => Key::Words(one()?),
            "shows" => Key::Shows(one()?),
            "link" => Key::Link(one()?),
            "picture" => Key::Picture(one()?),
            "many" => Key::Many(one()?),
            "hidden" => Key::Hidden(one()?),
            _ => return None,
        })
    }
    /// The element it is about.
    pub fn element(&self) -> Option<&str> {
        match self {
            Key::New(e) | Key::Inside(e) | Key::Classes(e) | Key::Words(e) | Key::Shows(e) | Key::Link(e) | Key::Picture(e) | Key::Many(e) | Key::Hidden(e) => Some(e),
            Key::Color(_) | Key::Class(_) | Key::Look(..) => None,
        }
    }
}
impl Now {
    pub fn class(&self, path: &[String]) -> Option<&Class> {
        self.classes.iter().find(|c| c.path == path)
    }
    fn class_mut(&mut self, path: &[String]) -> Option<&mut Class> {
        self.classes.iter_mut().find(|c| c.path == path)
    }
    /// Where a link goes, as a page writes it.
    pub fn href(&self, link: &Json) -> String {
        let to = shown_link(link);
        match to.strip_prefix("page:") {
            Some(p) => self.pages.get(p).cloned().unwrap_or_else(|| "#".into()),
            None if link["mode"] == "pageSection" || to.is_empty() => "#".into(),
            None => to,
        }
    }
    /// A link typed by a person in the words of Webflow, which follows a page when it moves; what else the old one
    /// said is kept.
    pub fn linked(&self, old: &Json, l: &str) -> Json {
        let l = l.trim();
        if !old.is_null() && self.href(old) == l {
            return old.clone();
        }
        let mut v = match (l.strip_prefix("mailto:"), l.strip_prefix("tel:"), self.pages.iter().find(|p| p.1 == l)) {
            (Some(m), ..) => json!({ "mode": "email", "to": m }),
            (_, Some(t), _) => json!({ "mode": "phone", "to": t }),
            (.., Some((id, _))) => json!({ "mode": "page", "to": { "pageId": id } }),
            // Without any, a link of Webflow can never have one again.
            _ => json!({ "mode": "url", "to": if l.is_empty() { "#" } else { l } }),
        };
        for n in ["openInNewTab", "rel"] {
            if !old[n].is_null() {
                v[n] = old[n].clone()
            }
        }
        v
    }
    /// `None` when what it is about is not there.
    pub fn get(&self, item: &str, k: &Key) -> Option<Json> {
        let el = || self.trees.get(item)?.find(k.element()?);
        Some(match k {
            Key::Color(id) => json!(self.vars.iter().find(|v| v.id == *id)?.value),
            Key::Class(p) => json!(self.class(p).is_some()),
            // A class that is yet to be made says nothing.
            Key::Look(p, at) => json!(self.class(p).and_then(|c| c.says.get(at))),
            Key::New(_) => el().map(El::kept).unwrap_or_default(),
            Key::Inside(_) => json!(el()?.below.iter().map(|b| &b.id).collect::<Vec<_>>()),
            Key::Classes(_) => json!(el()?.classes),
            Key::Words(_) => el()?.words(),
            Key::Shows(_) => match el()?.bound.get("text") {
                Some(b) => json!({ "list": b["collectionId"], "field": b["fieldId"] }),
                None => json!({ "text": flat(&el()?.words()) }),
            },
            Key::Link(_) => el()?.link.clone(),
            Key::Picture(_) => json!([el()?.asset, el()?.alt]),
            Key::Many(_) => el()?.list["limit"].clone(),
            Key::Hidden(_) => json!(el()?.hidden),
        })
    }
    /// Only here, to see what it comes to. What is not there any more is left.
    pub fn set(&mut self, item: &str, k: &Key, v: &Json, next: &mut dyn FnMut() -> String) {
        match k {
            Key::Color(id) => self.vars.iter_mut().filter(|x| x.id == *id).for_each(|x| x.value = s(v)),
            Key::Class(p) if v == true => {
                if self.class(p).is_none() {
                    self.fresh.insert(p.clone());
                    self.classes.push(Class { path: p.clone(), selector: p.iter().map(|n| format!(".{}", slug(n))).collect(), ..Class::default() })
                }
            }
            Key::Class(p) => self.classes.retain(|c| c.path != *p),
            Key::Look(p, at) => {
                if let Some(c) = self.class_mut(p) {
                    match v.as_str() {
                        Some(v) => c.says.insert(at.clone(), v.into()),
                        None => c.says.remove(at),
                    };
                }
            }
            Key::New(id) => {
                if v.is_null() {
                    self.made.remove(id);
                    return;
                }
                let e = El::from_kept(v);
                match self.trees.get_mut(item).and_then(|t| t.find_mut(id)) {
                    Some(old) => *old = e,
                    None => {
                        self.made.insert(id.clone(), e);
                    }
                }
            }
            _ => {
                let Some(tree) = self.trees.get_mut(item) else { return };
                let Some(id) = k.element() else { return };
                if let Key::Inside(_) = k {
                    let all: Vec<String> = v.as_array().into_iter().flatten().map(s).collect();
                    let Some(old) = tree.find(id).map(|e| e.below.iter().map(|b| b.id.clone()).collect::<Vec<_>>()) else { return };
                    let mut found: Vec<El> = all.iter().filter_map(|i| tree.take(i).or_else(|| self.made.remove(i))).collect();
                    let Some(e) = tree.find_mut(id) else { return };
                    // One that someone else put there since stays after the one it followed.
                    for left in std::mem::take(&mut e.below) {
                        // One that is not there yet goes elsewhere, or is no longer wanted.
                        if left.is_new() {
                            self.made.insert(left.id.clone(), left);
                            continue;
                        }
                        let after = old.iter().position(|o| *o == left.id).and_then(|i| old[..i].iter().rev().find_map(|b| found.iter().position(|f| f.id == *b))).map_or(0, |i| i + 1);
                        found.insert(after, left)
                    }
                    e.below = found;
                    return;
                }
                let Some(e) = tree.find_mut(id) else { return };
                match k {
                    Key::Classes(_) => e.classes = v.as_array().into_iter().flatten().map(s).collect(),
                    Key::Words(_) => e.set_words(v, next),
                    Key::Shows(_) if v["list"].is_string() => {
                        e.below.clear();
                        e.bound.insert("text".into(), json!({ "sourceType": "cms", "collectionId": v["list"], "fieldId": v["field"] }));
                    }
                    Key::Shows(_) => {
                        e.bound.remove("text");
                        e.set_words(&json!([v["text"]]), next)
                    }
                    Key::Link(_) => e.link = v.clone(),
                    Key::Picture(_) => (e.asset, e.alt) = (s(&v[0]), v[1].as_str().map(Into::into)),
                    Key::Many(_) => e.list["limit"] = v.clone(),
                    Key::Hidden(_) => e.hidden = v == true,
                    _ => {}
                }
            }
        }
    }
}
/// The words alone.
pub fn flat(w: &Json) -> String {
    match w {
        Json::String(t) => t.clone(),
        Json::Array(a) if a.first().is_some_and(Json::is_string) && a.len() == 4 && a[1].is_array() && a[3].is_array() => {
            if a[0] == "" {
                "\n".into()
            } else {
                flat(&a[3])
            }
        }
        Json::Array(a) => a.iter().map(flat).collect(),
        _ => String::new(),
    }
}
/// Whether two values are the same for Webflow, which writes some its own way.
pub fn same(k: &Key, a: &Json, b: &Json) -> bool {
    match (k, a, b) {
        (Key::Look(..) | Key::Color(_), Json::String(a), Json::String(b)) => {
            let bare = |t: &str| t.split_whitespace().collect::<Vec<_>>().join(" ").replace(", ", ",").to_lowercase();
            bare(a) == bare(b) || matches!((Rgba::parse(a), Rgba::parse(b)), (Some(a), Some(b)) if a.bits() == b.bits())
        }
        (Key::Link(_), a, b) => a == b || shown_link(a) == shown_link(b) && (a["openInNewTab"] == true) == (b["openInNewTab"] == true),
        (Key::Shows(_), a, b) if a["text"].is_string() && b["text"].is_string() => one_line(&s(&a["text"])) == one_line(&s(&b["text"])),
        (Key::Words(_), a, b) => plainer(a) == plainer(b),
        (Key::Picture(_), a, b) => s(&a[0]) == s(&b[0]) && a[1] == b[1],
        _ => a == b,
    }
}
/// Words with their links as they are read.
fn plainer(w: &Json) -> Json {
    match w {
        Json::Array(a) if a.len() == 4 && a[0].is_string() && a[1].is_array() => json!([a[0], a[1], shown_link(&a[2]), plainer(&a[3])]),
        Json::Array(a) => a.iter().map(plainer).collect(),
        w => w.clone(),
    }
}
/// A short name for an element, the same as long as it is there.
pub fn short(id: &str) -> String {
    xxh64(id.as_bytes())[..10].into()
}
/// The element one of these places names, wherever it is now.
pub fn at<'e>(tree: &'e El, place: &str) -> Option<&'e El> {
    let last = place.rsplit('.').next()?;
    tree.all().into_iter().find(|e| short(&e.id) == last)
}

/// The classes as the server lists them. One that completes others is told by its selector, which holds theirs.
pub fn classes(all: &[Json], vars: &[Var]) -> Vec<Class> {
    let mut out: Vec<Class> = vec![];
    let mut by: Vec<&Json> = all.iter().collect();
    by.sort_by_key(|c| s(&c["selector"]).matches('.').count());
    for c in by {
        let (name, selector) = (s(&c["name"]), s(&c["selector"]));
        let up = if c["isComboClass"] == true { out.iter().filter(|u: &&Class| selector.strip_prefix(&u.selector).is_some_and(|r| r.starts_with('.') && !r[1..].contains('.'))).max_by_key(|u| u.selector.len()) } else { None };
        let mut path = up.map(|u| u.path.clone()).unwrap_or_default();
        // One whose parents are not told apart is shown, and changed there only.
        let lost = c["isComboClass"] == true && path.is_empty();
        path.push(name);
        let mut says = BTreeMap::new();
        let mut add = |w: &str, p: &str, v: &Json| {
            for (n, v) in v.as_object().into_iter().flatten() {
                says.insert((w.to_string(), p.to_string(), n.clone()), css_value(v, vars));
            }
        };
        let mut width = |w: &str, v: &Json| {
            add(w, "noPseudo", &v["properties"]);
            for (p, v) in v["pseudos"].as_object().into_iter().flatten() {
                add(w, p, v)
            }
        };
        width("base", &c["properties"]["base"]);
        for (w, v) in c["properties"]["breakpoints"].as_object().into_iter().flatten().filter(|b| b.0 != "main") {
            width(w, v)
        }
        out.push(Class { path, selector, borrowed: lost || c["isFromLibrary"] == true, says })
    }
    // In the order of the site, which is that of its sheet.
    let order = |c: &Class| all.iter().position(|a| a["selector"] == *c.selector);
    out.sort_by_key(order);
    out
}
/// A value with its variables by their names in the page.
fn css_value(v: &Json, vars: &[Var]) -> String {
    let named = |id: &str| vars.iter().find(|x| x.id == id).map(|x| format!("var({})", x.css));
    if let Some(id) = v["id"].as_str() {
        return named(id).unwrap_or_default();
    }
    let mut t = s(v);
    while let Some((a, rest)) = t.split_once("@raw<|")
        && let Some((b, c)) = rest.split_once("|>")
    {
        t = format!("{a}{b}{c}")
    }
    for x in vars {
        t = t.replace(&format!("@var_{}", x.id), &format!("var({})", x.css))
    }
    t
}
pub fn var(of: &str, v: &Json) -> Var {
    let value = &v["value"];
    let value = match value {
        Json::Object(o) if o.contains_key("unit") => format!("{}{}", s(&value["value"]), s(&value["unit"])),
        // Another variable, which is not followed here.
        Json::Object(o) if o.contains_key("id") => format!("@{}", s(&value["id"])),
        Json::Object(_) => s(&value["value"]),
        v => s(v),
    };
    Var { id: s(&v["id"]), of: of.into(), name: s(&v["name"]), kind: s(&v["type"]), css: s(&v["cssName"]), value }
}
