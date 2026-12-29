// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The contents of a site kept in a tool of their own, Storyblok, Contentful or Sanity, which the code of the site
//! asks for what it shows. Kalka changes the contents there; how they look is in the code, which it opens another way.
//! Those of a site made with Wix or Squarespace are read and written the same way: these two only let others at the
//! contents, never at how a page looks.
//!
//! These tools can hold changes beside what is online, but only one lot for each content, whoever made them. As for
//! Webflow, those of Kalka wait in a [`Book`] on this computer, and are only written there when they are published: what
//! someone else left beside is then neither lost nor put online by mistake.
//!
//! A content is called by the number its tool gives it, and one of its translations `number:language`. Its fields are
//! told by their place, `body/[a1b2]/title`: see [`path`].
mod contentful;
mod door;
mod marks;
mod path;
mod rich;
mod sanity;
mod squarespace;
mod storyblok;
mod wix;

use crate::book::{About, Book, Kept, Pair};
use crate::code::digest::xxh64;
use crate::model::*;
use crate::{Money, Trouble, plain, s};
use kalka_net::Net;
use path::{find, held, key_of, keys, parted, put, same, within};
use rich::Dialect;
use serde_json::{Value as Json, json};
use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};

const PER_PAGE: usize = 50;
/// How many contents a page is read with: those it names, and those these name.
const TOGETHER: usize = 60;
/// Whether visitors see a content.
const VISIBLE: &str = "visible";
/// What the order of a list is kept under, before its place.
const ORDER: &str = "order:";
/// The blocks a change adds or takes away, whole.
const BODY: &str = "body:";
/// What a content holds once ours is written, until it is online too: found again after a sending that was cut.
const GOING: &str = "going";
/// A content that is only on this computer until it is published, whole: its tool would show it to visitors at once.
const NEW: &str = "new";
/// What it was once it got there: undoing takes it away as long as nobody worked on it.
const CAME: &str = "came";

/// Where the contents are, and the token the person made there for Kalka. It has no `Debug`, so that it ends in no log.
#[derive(Clone)]
pub enum Tool {
    /// `space` is a number.
    Storyblok { space: String, token: String },
    Contentful { space: String, environment: String, token: String, europe: bool },
    Sanity { project: String, dataset: String, token: String },
    /// `site` is the number of the site, as the address of its dashboard has it.
    Wix { site: String, key: String },
    Squarespace { key: String },
}

/// What the tool says of the whole.
#[derive(Clone, Debug, Default)]
struct Place {
    name: String,
    /// The site that shows them, when the tool knows it.
    address: String,
    /// What each language is called by, and its name; the first is the one contents are written in. None when the
    /// tool has a single one.
    tongues: Vec<(String, String)>,
    lists: Vec<List>,
    may: May,
}
/// One content as its tool has it.
#[derive(Clone, Debug, Default)]
struct Doc {
    id: String,
    /// What its tool also calls it, on the pages.
    alias: String,
    list: String,
    title: String,
    /// The end of its address on the site, when it has one.
    path: Option<String>,
    version: String,
    online: bool,
    /// Something in it is not online yet.
    beside: bool,
    /// It cannot be shown before someone takes it out of the archives there.
    archived: bool,
    /// Its tool has no way to hide it, or does not let one: it stays as it is.
    always: bool,
    /// What can change, in the words of the tool: what is online when the tool keeps the rest apart.
    content: Json,
    /// The same with what waits there, when it is another document.
    draft: Option<Json>,
    /// Whatever the tool wants back.
    more: Json,
}
#[derive(Clone, Debug, PartialEq)]
enum Kind {
    Text,
    /// With what its tool lets in.
    Rich(Dialect, Json),
    /// Whether it is written as words, and whether it is whole.
    Number { words: bool, whole: bool },
    Yes,
    Day,
    Moment,
    Choice,
    Several,
    /// In this currency.
    Price(String),
    Link,
    Slug,
    Picture,
    Pictures,
    /// Other contents; `one` when it is not a list.
    Items { one: bool },
    /// Pieces of this content, one after the other. Their fields are told apart.
    Blocks,
    Other,
}
/// A value of a content, and where it is.
#[derive(Clone, Debug)]
struct Slot {
    kind: Kind,
    /// Its value only says its kind, and what can be chosen, until [`Read::field`] gives it.
    field: Field,
    /// In another language: where the value it stands for is.
    instead: String,
    /// It is what the content is called by.
    title: bool,
    /// Only its tool shows it, not the site: an element that says the same words is not it.
    inner: bool,
}
impl Slot {
    fn new(at: &str, name: &str, kind: Kind) -> Slot {
        let value = match &kind {
            Kind::Text | Kind::Slug => Value::Text(String::new()),
            Kind::Rich(..) => Value::Rich(String::new()),
            Kind::Number { .. } => Value::Number(None),
            Kind::Yes => Value::Yes(false),
            Kind::Day => Value::Date(String::new()),
            Kind::Moment => Value::Moment(String::new()),
            Kind::Choice => Value::Choice(String::new(), vec![]),
            Kind::Several => Value::Several(vec![], vec![]),
            Kind::Price(c) => Value::Price(String::new(), c.clone()),
            Kind::Link => Value::Link(String::new()),
            Kind::Picture => Value::Picture(None),
            Kind::Pictures => Value::Pictures(vec![]),
            Kind::Items { .. } => Value::Items(vec![]),
            Kind::Blocks | Kind::Other => Value::Other(String::new()),
        };
        let field = Field { id: at.into(), name: name.into(), value, fixed: matches!(kind, Kind::Blocks | Kind::Other), ..Field::default() };
        Slot { kind, field, instead: String::new(), title: false, inner: false }
    }
}
/// A block of a list: where it is, what it is, and the name it has there.
#[derive(Clone, Debug, Default)]
struct Block {
    at: String,
    kind: String,
    name: String,
    /// The content it is, in a list of contents.
    item: String,
}
#[derive(Clone, Debug, Default)]
struct Layout {
    slots: Vec<Slot>,
    blocks: Vec<Block>,
}

/// One of the forms a product is sold in, as its tool has it.
#[derive(Clone, Debug, Default)]
struct Form {
    id: String,
    options: Vec<(String, String)>,
    /// Its `price`, `before`, `sku` and `stock`, where changes find them.
    content: Json,
    picture: Option<There>,
    currency: String,
    online: bool,
    sold_out: bool,
}

/// What each tool does its own way.
trait Cms: Send {
    fn name(&self) -> &'static str;
    /// What its blocks are known by.
    fn key(&self) -> &'static str;
    fn net(&self) -> &Net;
    fn place(&mut self) -> Result<Place, Trouble>;
    /// One page of a list, and how many there are in all. `waiting` and `language` are not its business.
    fn rows(&mut self, list: &str, search: &str, page: usize) -> Result<(Vec<Brief>, usize), Trouble>;
    /// Those that are not found are left out.
    fn read(&mut self, ids: &[String]) -> Result<Vec<Doc>, Trouble>;
    /// Where everything is in a content, for one language; nothing for the first.
    fn layout(&self, content: &Json, list: &str, tongue: Option<&str>) -> Layout;
    /// The other contents and the pictures a value names, and it does not say what they are called.
    fn names(&self, kind: &Kind, raw: &Json) -> Vec<String>;
    fn called(&mut self, ids: &[String]) -> Result<BTreeMap<String, About>, Trouble>;
    /// `like` has what can be chosen.
    fn value(&self, kind: &Kind, like: &Value, raw: &Json, about: &BTreeMap<String, About>) -> (Value, usize);
    /// Nothing when the tool has no such value.
    fn raw(&self, kind: &Kind, was: &Json, v: &Value, about: &BTreeMap<String, About>) -> Option<Json>;
    /// Another block that is the same, with keys of its own.
    fn again(&self, block: &Json) -> Json;
    /// Writes it, if nobody else did since it was read, and shows or hides it.
    fn write(&mut self, was: &Doc, content: &Json, draft: Option<&Json>, online: bool) -> Result<(), Trouble>;
    /// A new one that nobody sees.
    fn make(&mut self, list: &str, title: &str) -> Result<String, Trouble>;
    fn erase(&mut self, doc: &Doc) -> Result<(), Trouble>;
    fn upload(&mut self, name: &str, kind: &str, bytes: &[u8], alt: &str) -> Result<There, Trouble>;
    /// A sending that was cut left something there which is not in what was read.
    fn left(&self, _: &Doc) -> bool {
        false
    }
    /// It knows the whole address of each content on the site, not only how it ends.
    fn whole(&self) -> bool {
        false
    }
    /// A new content and what it is called, when the tool would show it at once: it is then kept here until it is
    /// published. Nothing when [`Cms::make`] can hide it.
    fn blank(&mut self, _list: &str, _title: &str) -> Option<Doc> {
        None
    }
    /// Puts one of those there, unless a sending that was cut already did, and says what it is called from now on.
    fn add(&mut self, _new: &Doc, _content: &Json) -> Result<String, Trouble> {
        no("type")
    }
    /// What a product comes in, and its forms: each is a content too.
    fn forms(&self, _doc: &Doc) -> (Vec<Options>, Vec<Form>) {
        (vec![], vec![])
    }
    /// One more form of a product, like the first of those it has.
    fn form(&mut self, _doc: &Doc, _options: &[(String, String)]) -> Result<Doc, Trouble> {
        no("type")
    }
}

/// A content as one edits it, with what waits for it.
#[derive(Clone, Debug)]
struct Read {
    id: String,
    doc: Doc,
    content: Json,
    layout: Layout,
    about: BTreeMap<String, About>,
}
impl Read {
    fn slot(&self, at: &str) -> Option<&Slot> {
        self.layout.slots.iter().find(|s| s.field.id == at)
    }
}

fn no<T>(why: &str) -> Result<T, Trouble> {
    Err(Trouble::Refused(why.into(), String::new()))
}
/// The content, and the language it is asked in.
fn tongue_of(id: &str) -> (&str, Option<&str>) {
    id.split_once(':').map_or((id, None), |(i, t)| (i, Some(t)))
}
fn state(v: &Json) -> String {
    // The order of what an object holds says nothing, and a tool can change it.
    fn sorted(v: &Json) -> Json {
        match v {
            Json::Object(o) => o.iter().collect::<BTreeMap<_, _>>().into_iter().map(|(k, v)| (k.clone(), sorted(v))).collect(),
            Json::Array(a) => a.iter().map(sorted).collect(),
            v => v.clone(),
        }
    }
    xxh64(sorted(v).to_string().as_bytes())
}
/// Sixteen signs that nothing else has.
fn fresh() -> String {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let now = kalka_here::SystemTime::now().duration_since(kalka_here::UNIX_EPOCH).map_or(0, |d| d.as_nanos());
    xxh64(format!("{now}/{}/{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)).as_bytes())
}
/// In the form tools give their own: `1f0c…-….`.
fn uuid() -> String {
    let h = format!("{}{}", fresh(), fresh());
    format!("{}-{}-4{}-a{}-{}", &h[..8], &h[8..12], &h[13..16], &h[17..20], &h[20..32])
}
/// A name a person reads, from one a programmer wrote: `hero_title` and `heroTitle` are both `Hero title`.
fn spoken(name: &str) -> String {
    let mut out = String::new();
    let mut low = false;
    for c in name.trim_matches('_').chars() {
        if c == '_' || c == '-' {
            out.push(' ');
            low = false;
            continue;
        }
        if c.is_uppercase() && low {
            out.push(' ')
        }
        low = c.is_lowercase() || c.is_ascii_digit();
        if out.is_empty() { out.extend(c.to_uppercase()) } else { out.extend(c.to_lowercase()) }
    }
    out
}
fn under(up: &str, name: &str) -> String {
    if up.is_empty() { name.into() } else { format!("{up}, {name}") }
}
fn order_of(v: &Json) -> Vec<String> {
    v.as_array().into_iter().flatten().map(s).collect()
}

/// Brings a content where a change leads, or back. Each thing has to be as the change found it, unless `over`; what is
/// already where it goes is left alone, as after a sending that was cut.
fn turned(content: &Json, k: &Kept, back: bool, over: bool, key: &str) -> Result<Json, Trouble> {
    let mut to = content.clone();
    let body = |list: &str, one: &str| k.aside.get(&format!("{BODY}{list}/[{one}]")).and_then(|b| serde_json::from_str::<Json>(b).ok());
    let order = |to: &mut Json| -> Result<(), Trouble> {
        for (n, p) in &k.fields {
            let Some(list) = n.strip_prefix(ORDER) else { continue };
            let (from, new) = if back { (&p.new, &p.was) } else { (&p.was, &p.new) };
            let (from, new) = (order_of(from), order_of(new));
            let all = find(to, list, key).cloned().unwrap_or_else(|| json!([]));
            let Some(now) = keys(&all, key) else { return no("conflict") };
            if now == new {
                continue;
            }
            if now != from && !over {
                return no("conflict");
            }
            let blocks: BTreeMap<&str, &Json> = all.as_array().into_iter().flatten().filter_map(|b| Some((key_of(b, key)?, b))).collect();
            // Someone worked on what goes away since.
            for gone in now.iter().filter(|b| !new.contains(b) && from.contains(b)) {
                if !over && body(list, gone).is_some_and(|b| state(&b) != state(blocks[gone.as_str()])) {
                    return no("conflict");
                }
            }
            let mut out = vec![];
            for one in &new {
                match blocks.get(one.as_str()).map(|b| (*b).clone()).or_else(|| body(list, one)) {
                    Some(b) => out.push(b),
                    None if over => {}
                    None => return no("gone"),
                }
            }
            // What others added is neither ours nor the one before: it stays.
            out.extend(now.iter().filter(|b| !new.contains(b) && !from.contains(b)).map(|b| blocks[b.as_str()].clone()));
            if !put(to, list, &Json::Array(out), key) && !over {
                return no("gone");
            }
        }
        Ok(())
    };
    if !back {
        order(&mut to)?
    }
    for (n, p) in k.fields.iter().filter(|f| f.0 != VISIBLE && !f.0.starts_with(ORDER)) {
        let (from, new) = if back { (&p.new, &p.was) } else { (&p.was, &p.new) };
        let now = held(&to, n, key);
        if same(&now, new) && now.is_null() == new.is_null() {
            continue;
        }
        if !over && !same(&now, from) {
            return no("conflict");
        }
        if !put(&mut to, n, new, key) && !over {
            return no("gone");
        }
    }
    if back {
        order(&mut to)?
    }
    Ok(to)
}

pub struct Headless {
    cms: Box<dyn Cms>,
    /// The site that shows the contents, when the person said it.
    site: String,
    book: Book,
    place: Option<Place>,
    /// What was read, for `plan` to answer at once.
    seen: BTreeMap<String, Read>,
    called: BTreeMap<String, About>,
    /// The addresses the site says it has.
    addresses: Option<Vec<String>>,
}
impl Headless {
    /// `site` is the address of the site that shows these contents, for its pages to be drawn; some tools know it.
    /// `book` is the file where changes wait.
    pub fn new(net: &Net, tool: Tool, site: Option<&str>, book: Option<PathBuf>) -> Result<Headless, Trouble> {
        Headless::at(net, tool, None, site, book)
    }
    /// The same with a tool that is on this computer, for the trials.
    pub fn at(net: &Net, tool: Tool, home: Option<&str>, site: Option<&str>, book: Option<PathBuf>) -> Result<Headless, Trouble> {
        let site = match site.map(str::trim).filter(|s| !s.is_empty()) {
            Some(s) => crate::shop_address(s).ok_or(Trouble::Net(kalka_net::Error::Address))?,
            None => String::new(),
        };
        let cms: Box<dyn Cms> = match tool {
            Tool::Storyblok { space, token } => Box::new(storyblok::Storyblok::new(net, home, &space, token)?),
            Tool::Contentful { space, environment, token, europe } => Box::new(contentful::Contentful::new(net, home, &space, &environment, token, europe)?),
            Tool::Sanity { project, dataset, token } => Box::new(sanity::Sanity::new(net, home, &project, &dataset, token)?),
            Tool::Wix { site, key } => Box::new(wix::Wix::new(net, home, &site, key)?),
            Tool::Squarespace { key } => Box::new(squarespace::Squarespace::new(net, home, key)?),
        };
        Ok(Headless { cms, site, book: Book::at(book), place: None, seen: BTreeMap::new(), called: BTreeMap::new(), addresses: None })
    }
    fn ready(&mut self) -> Result<(), Trouble> {
        self.place()?;
        self.book.load()
    }
    fn place(&mut self) -> Result<Place, Trouble> {
        if self.place.is_none() {
            self.place = Some(self.cms.place()?)
        }
        Ok(self.place.clone().unwrap_or_default())
    }
    /// The language of a translation, checked; nothing for the one contents are written in.
    fn tongue<'i>(&self, id: &'i str) -> Result<(&'i str, Option<&'i str>), Trouble> {
        let (id, tongue) = tongue_of(id);
        let all = self.place.as_ref().map(|p| p.tongues.as_slice()).unwrap_or_default();
        match tongue {
            Some(t) if !all.iter().skip(1).any(|a| a.0 == t) => no("gone"),
            t => Ok((id, t)),
        }
    }
    fn doc(&mut self, id: &str) -> Result<Doc, Trouble> {
        if let Some(d) = self.book.waiting(id).and_then(new_one) {
            return Ok(d);
        }
        match self.cms.read(&[id.to_string()])?.pop() {
            Some(d) => Ok(d),
            None => no("gone"),
        }
    }
    /// With what waits for it, whatever became of it there: publishing it says what does not fit any more.
    fn with(&mut self, id: &str, doc: Doc) -> Result<Read, Trouble> {
        let (_, tongue) = self.tongue(id)?;
        let key = self.cms.key();
        let k = self.book.waiting(id);
        let content = match k {
            Some(k) => turned(&doc.content, k, false, true, key)?,
            None => doc.content.clone(),
        };
        let mut layout = self.cms.layout(&content, &doc.list, tongue);
        if let Some(k) = k {
            self.called.extend(k.about.iter().map(|(n, a)| (n.clone(), a.clone())))
        }
        let mut shown = Slot::new(VISIBLE, "Visible", Kind::Yes);
        shown.field.fixed = doc.archived || doc.always;
        layout.slots.insert(layout.slots.iter().take_while(|s| matches!(s.field.id.as_str(), "name" | "slug")).count(), shown);
        let mut r = Read { id: id.into(), doc, content, layout, about: BTreeMap::new() };
        self.name(&mut r)?;
        Ok(r)
    }
    /// Learns what the contents it names are called. One that is not found has no name, and counts as lost.
    fn name(&mut self, r: &mut Read) -> Result<(), Trouble> {
        let key = self.cms.key();
        let all: BTreeSet<String> = r.layout.slots.iter().flat_map(|s| self.cms.names(&s.kind, find(&r.content, &s.field.id, key).unwrap_or(&Json::Null))).collect();
        let new: Vec<String> = all.iter().filter(|i| !self.called.contains_key(*i)).cloned().collect();
        if !new.is_empty() {
            let found = self.cms.called(&new)?;
            self.called.extend(found)
        }
        for b in r.layout.blocks.iter_mut().filter(|b| b.name.is_empty()) {
            // An entry of a list of contents is called as the content is.
            b.name = self.called.get(&b.item).map(|a| a.title.clone()).unwrap_or_default()
        }
        r.about = all.into_iter().filter_map(|i| Some((i.clone(), self.called.get(&i)?.clone()))).collect();
        Ok(())
    }
    fn visible(&self, r: &Read) -> bool {
        self.book.waiting(&r.id).and_then(|k| k.fields.get(VISIBLE)).map_or(r.doc.online, |p| p.new == true)
    }
    fn field(&self, r: &Read, slot: &Slot) -> Field {
        if slot.field.id == VISIBLE {
            return Field { value: Value::Yes(self.visible(r)), ..slot.field.clone() };
        }
        let at = |at: &str| find(&r.content, at, self.cms.key()).unwrap_or(&Json::Null);
        let give = |raw: &Json| self.cms.value(&slot.kind, &slot.field.value, raw, &r.about);
        let raw = at(&slot.field.id);
        let (mut value, lost) = give(raw);
        if slot.kind == Kind::Blocks {
            let its: Vec<&str> = r.layout.blocks.iter().filter(|b| parted(&b.at).is_some_and(|p| p.0 == slot.field.id)).map(|b| b.name.as_str()).collect();
            value = Value::Other(its.join(", "))
        }
        let instead = (!slot.instead.is_empty() && same(raw, &Json::Null)).then(|| give(at(&slot.instead)).0);
        Field { value, lost, instead, ..slot.field.clone() }
    }
    fn part(&self, r: &Read) -> Part {
        let fields: Vec<Field> = r.layout.slots.iter().map(|s| self.field(r, s)).collect();
        let blocks = r.layout.blocks.iter().map(|b| {
            let words = r.layout.slots.iter().position(|s| s.kind == Kind::Text && s.field.id.rsplit_once('/').is_some_and(|p| p.0 == b.at)).map(|i| shown(&fields[i].value));
            // The list says whether something in it can move.
            let fixed = r.slot(parted(&b.at).unwrap_or_default().0).is_none_or(|l| l.field.fixed && l.kind != Kind::Blocks);
            (b.at.clone(), Piece { kind: b.kind.clone(), name: b.name.clone(), words, stays: fixed, kept: fixed, ..Piece::default() })
        });
        let (options, variants) = self.variants(r);
        Part { title: self.title(r), version: r.doc.version.clone(), touches: Some(1), pieces: blocks.collect(), fields, options, variants, ..Part::default() }
    }
    /// The forms of a product with what waits for each, and those that wait to be added.
    fn variants(&self, r: &Read) -> (Vec<Options>, Vec<Variant>) {
        let (mut options, forms) = self.cms.forms(&r.doc);
        let Some(like) = forms.first().cloned() else { return (options, vec![]) };
        let more = self.book.kept.iter().filter(|k| !k.live && k.of == r.id).filter_map(|k| {
            let d = new_one(k)?;
            Some(Form { id: d.id, options: k.options.clone(), content: d.content, picture: None, currency: like.currency.clone(), online: false, sold_out: false })
        });
        let more: Vec<Form> = more.collect();
        for (n, v) in more.iter().flat_map(|f| &f.options) {
            if let Some(o) = options.iter_mut().find(|o| o.name == *n && !o.values.contains(v)) {
                o.values.push(v.clone())
            }
        }
        let all = forms.into_iter().chain(more).map(|f| {
            let k = self.book.waiting(&f.id);
            let now = k.and_then(|k| turned(&f.content, k, false, true, self.cms.key()).ok()).unwrap_or(f.content);
            let price = |n: &str| Money::read(now[n].as_str()?, &f.currency);
            let online = k.filter(|k| !k.aside.contains_key(NEW)).and_then(|k| k.fields.get(VISIBLE)).map_or(f.online, |p| p.new == true);
            let stock = now["stock"].as_i64();
            Variant { price: price("price"), before: price("before"), picture: f.picture, sku: s(&now["sku"]), stock, sold_out: stock.map_or(f.sold_out, |n| n <= 0), hidden: !online, inherits: vec![], waiting: k.is_some(), options: f.options, id: f.id }
        });
        (options, all.collect())
    }
    fn title(&self, r: &Read) -> String {
        let asked = self.cms.layout(&r.content, &r.doc.list, None).slots.into_iter().find(|s| s.title);
        let now = asked.and_then(|s| find(&r.content, &s.field.id, self.cms.key())).map(s).unwrap_or_default();
        if now.is_empty() { r.doc.title.clone() } else { now }
    }
    fn whole(&mut self, id: &str) -> Result<Read, Trouble> {
        let of = self.tongue(id)?.0.to_string();
        let d = self.doc(&of)?;
        let r = self.with(id, d)?;
        self.seen.insert(id.into(), r.clone());
        Ok(r)
    }

    /// What an edit makes of a field, before anything leaves.
    fn wanted(&self, f: &Field, slot: &Slot, was: &Json, about: &BTreeMap<String, About>, what: &What) -> Result<Value, Cannot> {
        let v = match what {
            What::Words(w) => typed(&f.value, w).ok_or(Cannot::Value)?,
            What::Link(l) if matches!(f.value, Value::Link(_)) => Value::Link(l.clone()),
            What::Picture { picture, alt } if matches!(f.value, Value::Picture(_)) => {
                let there = match picture {
                    Picture::There(p) => p.clone(),
                    p => There { address: called(p), ..There::default() },
                };
                Value::Picture(Some(There { alt: alt.clone().unwrap_or(there.alt), ..there }))
            }
            What::Value(v) => v.clone(),
            _ => return Err(Cannot::Kind),
        };
        fits(f, &v)?;
        if matches!(what, What::Picture { picture: Picture::New { .. }, .. }) {
            return Ok(v);
        }
        if v != f.value && slot.field.id != VISIBLE {
            self.cms.raw(&slot.kind, was, &v, about).ok_or(Cannot::Value)?;
        }
        Ok(v)
    }
    /// The entries of a list after an edit on one of them, by their keys: a copy has none yet.
    fn moved(all: &[String], one: &str, what: &What, near: Option<&str>) -> Result<Vec<Option<String>>, Cannot> {
        let i = all.iter().position(|k| k == one).ok_or(Cannot::Unknown)?;
        let mut out: Vec<Option<String>> = all.iter().cloned().map(Some).collect();
        match what {
            What::Remove => drop(out.remove(i)),
            What::Copy => out.insert(i + 1, None),
            What::Move { side, .. } => {
                let near = near.filter(|n| *n != one).ok_or(Cannot::Kind)?;
                out.remove(i);
                let n = out.iter().position(|k| k.as_deref() == Some(near)).ok_or(Cannot::Unknown)?;
                out.insert(n + (*side == Side::After) as usize, Some(one.into()))
            }
            _ => return Err(Cannot::Kind),
        }
        Ok(out)
    }
    /// The list an edit changes the order of, and what it becomes.
    fn ordered<'e>(&self, r: &Read, item: &str, at: &'e str, what: &'e What) -> Result<(&'e str, Vec<Option<String>>), Cannot> {
        let (list, one) = parted(at).ok_or(Cannot::Kind)?;
        let slot = r.slot(list).ok_or(Cannot::Unknown)?;
        let near = match what {
            What::Move { near: Origin::Piece { item: i, at }, .. } => Some(parted(at).filter(|p| i == item && p.0 == list).ok_or(Cannot::Kind)?.1),
            What::Move { .. } => return Err(Cannot::Kind),
            _ => None,
        };
        let blocks = slot.kind == Kind::Blocks;
        if slot.field.fixed && !blocks {
            return Err(Cannot::Given);
        }
        // Showing the same content twice is no copy of it.
        if !blocks && *what == What::Copy {
            return Err(Cannot::Kind);
        }
        let all: Vec<String> = r.layout.blocks.iter().filter_map(|b| parted(&b.at)).filter(|p| p.0 == list).map(|p| p.1.to_string()).collect();
        let to = Headless::moved(&all, one, what, near)?;
        if to.len() < all.len() && (slot.field.needed && to.is_empty() || slot.field.least.is_some_and(|l| (to.len() as f64) < l)) || to.len() > all.len() && slot.field.most.is_some_and(|m| to.len() > m) {
            return Err(Cannot::Value);
        }
        Ok((list, to))
    }
    fn one(&self, page: &Page, e: &Edit, gone: &mut Vec<(String, String)>) -> Planned {
        let (item, at) = match &e.on {
            Origin::Field { item, field } => (item, field),
            Origin::Piece { item, at } => (item, at),
            Origin::Unknown => return Err(Cannot::Unknown),
        };
        let part = page.parts.get(item).ok_or(Cannot::Unknown)?;
        let r = self.seen.get(item).ok_or(Cannot::Unknown)?;
        if gone.iter().any(|g| g.0 == *item && within(at, &g.1)) {
            return Err(Cannot::Unknown);
        }
        let say = |before: String, after: String| Ok(Write { item: item.clone(), title: part.title.clone(), before, after, version: part.version.clone(), touches: part.touches });
        if let Origin::Piece { .. } = e.on {
            let (list, to) = self.ordered(r, item, at, &e.what)?;
            let name = |k: &str| part.pieces.get(&format!("{list}/[{k}]")).map(|p| p.name.clone()).unwrap_or_default();
            let before: Vec<String> = part.pieces.keys().filter_map(|a| parted(a)).filter(|p| p.0 == list).map(|p| p.1.to_string()).collect();
            let order: Vec<String> = r.layout.blocks.iter().filter_map(|b| parted(&b.at)).filter(|p| p.0 == list && before.iter().any(|b| b == p.1)).map(|p| name(p.1)).collect();
            let own = parted(at).map(|p| name(p.1)).unwrap_or_default();
            let after: Vec<String> = to.iter().map(|k| k.as_deref().map_or(own.clone(), &name)).collect();
            if e.what == What::Remove {
                gone.push((item.clone(), at.clone()))
            }
            return say(order.join(", "), after.join(", "));
        }
        let f = part.fields.iter().find(|f| f.id == *at).ok_or(Cannot::Unknown)?;
        let slot = r.slot(at).ok_or(Cannot::Unknown)?;
        let was = find(&r.content, at, self.cms.key()).unwrap_or(&Json::Null);
        let v = self.wanted(f, slot, was, &r.about, &e.what)?;
        say(shown(&f.value), shown(&v))
    }

    /// Prepares the changes of one content: they are added to what waits for it.
    fn prepare(&mut self, page: &Page, item: &str, edits: &[&Edit]) -> Result<Option<Change>, Trouble> {
        let of = self.tongue(item)?.0.to_string();
        let doc = self.doc(&of)?;
        let tongue = tongue_of(item).1;
        let live = doc.content.clone();
        let mut r = self.with(item, doc)?;
        let key = self.cms.key();
        let part = page.parts.get(item);
        let title = self.title(&r);
        let mut k = self.book.waiting(item).cloned().unwrap_or_else(|| Kept { item: item.into(), title, ..Kept::default() });
        for e in edits {
            match &e.on {
                Origin::Piece { at, .. } => {
                    let (list, to) = self.ordered(&r, item, at, &e.what).map_err(|c| if c == Cannot::Unknown { Trouble::Refused("version".into(), String::new()) } else { refused(c) })?;
                    let now = find(&r.content, list, key).cloned().unwrap_or_default();
                    let by = |one: &str| now.as_array().into_iter().flatten().find(|b| self.key_of(b) == one).cloned();
                    let own = parted(at).and_then(|p| by(p.1)).unwrap_or_default();
                    let new: Json = to.iter().map(|k| k.as_deref().map_or_else(|| self.cms.again(&own), |k| by(k).unwrap_or_default())).collect();
                    let list = list.to_string();
                    put(&mut r.content, &list, &new, key);
                    if r.slot(&list).is_some_and(|s| s.kind == Kind::Blocks) {
                        Headless::reorder(&mut k, &live, &list, &new, key)
                    } else {
                        Headless::note(&mut k, &live, &list, &new, key)
                    }
                    r.layout = self.cms.layout(&r.content, &r.doc.list, tongue);
                }
                Origin::Field { field, .. } => {
                    let Some(slot) = r.slot(field).cloned().or_else(|| (field == VISIBLE).then(|| Slot::new(VISIBLE, "Visible", Kind::Yes))) else { return no("version") };
                    let mut f = self.field(&r, &slot);
                    if let Some(p) = k.fields.get(VISIBLE).filter(|_| field == VISIBLE) {
                        f.value = Value::Yes(p.new == true)
                    }
                    // Only what is changed has to be as it was read: another field meanwhile is no conflict.
                    let first = !k.fields.contains_key(field);
                    if first && part.and_then(|p| p.fields.iter().find(|r| r.id == *field)).is_some_and(|p| p.value != f.value) {
                        return no("version");
                    }
                    let was = find(&r.content, field, key).cloned().unwrap_or_default();
                    let mut v = self.wanted(&f, &slot, &was, &r.about, &e.what).map_err(refused)?;
                    if field == VISIBLE {
                        let (was, new) = (json!(r.doc.online), json!(v == Value::Yes(true)));
                        if was == new && k.made.is_empty() { k.fields.remove(VISIBLE) } else { k.fields.insert(VISIBLE.into(), Pair { was, new }) };
                        continue;
                    }
                    if let (Value::Picture(Some(p)), What::Picture { picture: Picture::New { name, bytes }, .. }) = (&mut v, &e.what) {
                        *p = self.upload(name, bytes, &p.alt.clone())?;
                    }
                    if let Value::Picture(Some(p)) = &v {
                        self.learn(&mut r, &mut k, &p.id, About { title: String::new(), address: p.address.clone(), alt: p.alt.clone() }, matches!(e.what, What::Picture { picture: Picture::New { .. }, .. }))
                    }
                    if let Value::Items(all) = &v {
                        for (i, t) in all {
                            self.learn(&mut r, &mut k, i, About { title: t.clone(), ..About::default() }, false)
                        }
                    }
                    // The same value written another way is no change.
                    if v == f.value {
                        continue;
                    }
                    let Some(new) = self.cms.raw(&slot.kind, &was, &v, &r.about) else { return no("value") };
                    if !put(&mut r.content, field, &new, key) {
                        return no("version");
                    }
                    let new = held(&r.content, field, key);
                    Headless::note(&mut k, &live, field, &new, key)
                }
                Origin::Unknown => {}
            }
        }
        // A block that is not there yet goes with all it holds.
        let lists: Vec<String> = k.fields.keys().filter_map(|n| n.strip_prefix(ORDER)).map(Into::into).collect();
        for list in lists {
            let (was, new) = (order_of(&k.fields[&format!("{ORDER}{list}")].was), order_of(&k.fields[&format!("{ORDER}{list}")].new));
            for one in new.iter().filter(|n| !was.contains(n)) {
                let at = format!("{list}/[{one}]");
                if let Some(b) = find(&r.content, &at, key) {
                    k.aside.insert(format!("{BODY}{at}"), b.to_string());
                }
            }
        }
        k.title = self.title(&r);
        if k.fields.is_empty() && k.made.is_empty() {
            if k.id > 0 {
                self.book.drop(k.id);
                self.book.save()?
            }
            return Ok(None);
        }
        if k.id == 0 {
            k.id = self.book.number()
        }
        self.done(k).map(Some)
    }
    /// What a thing just chosen is called, for the change to say it later.
    fn learn(&mut self, r: &mut Read, k: &mut Kept, id: &str, about: About, new: bool) {
        if id.is_empty() {
            return;
        }
        if new {
            self.called.insert(id.into(), about.clone());
        }
        let known = self.called.entry(id.into()).or_insert(about).clone();
        r.about.insert(id.into(), known.clone());
        k.about.insert(id.into(), known);
    }
    fn key_of(&self, b: &Json) -> String {
        key_of(b, self.cms.key()).unwrap_or_default().into()
    }
    /// Remembers a value, and what it was on the site.
    fn note(k: &mut Kept, live: &Json, at: &str, new: &Json, key: &str) {
        // In a block this change adds: it is kept with it.
        let added = |k: &Kept| k.fields.iter().any(|(n, p)| n.strip_prefix(ORDER).is_some_and(|l| at.strip_prefix(l).is_some_and(|r| r.strip_prefix("/[").and_then(|r| r.split(']').next()).is_some_and(|b| !order_of(&p.was).iter().any(|w| w == b)))));
        if added(k) {
            return;
        }
        let was = k.fields.get(at).map_or_else(|| held(live, at, key), |p| p.was.clone());
        if was == *new { k.fields.remove(at) } else { k.fields.insert(at.into(), Pair { was, new: new.clone() }) };
    }
    /// Remembers the order of a list, with what it does not have any more.
    fn reorder(k: &mut Kept, live: &Json, list: &str, new: &Json, key: &str) {
        let (name, new) = (format!("{ORDER}{list}"), keys(new, key).unwrap_or_default());
        // A list in a block this change adds is kept with it.
        if find(live, list, key).is_none() {
            return;
        }
        let was = k.fields.get(&name).map_or_else(|| keys(&held(live, list, key), key).unwrap_or_default(), |p| order_of(&p.was));
        for one in was.iter().filter(|w| !new.contains(w)) {
            let at = format!("{list}/[{one}]");
            k.fields.retain(|n, _| !within(n.strip_prefix(ORDER).unwrap_or(n), &at));
            k.aside.retain(|n, _| !n.strip_prefix(BODY).is_some_and(|n| within(n, &at)));
            if let Some(b) = find(live, &at, key) {
                k.aside.insert(format!("{BODY}{at}"), b.to_string());
            }
        }
        // Nothing of a block that came and went, nor of one that is there again.
        k.aside.retain(|n, _| n.strip_prefix(BODY).and_then(parted).is_none_or(|(l, one)| l != list || was.iter().any(|w| w == one) != new.iter().any(|w| w == one)));
        if was == new { k.fields.remove(&name) } else { k.fields.insert(name, Pair { was: json!(was), new: json!(new) }) };
    }
    fn done(&mut self, k: Kept) -> Result<Change, Trouble> {
        let c = k.change();
        self.book.put(k);
        self.book.save()?;
        Ok(c)
    }

    /// Brings a content where a change leads, or back, and shows it to visitors when they are to see it.
    fn bring(&mut self, k: &mut Kept, back: bool, over: bool) -> Result<(), Trouble> {
        if let Some(d) = new_one(k) {
            return self.bring_new(k, d, back, over);
        }
        let id = self.tongue(&k.item)?.0.to_string();
        let d = self.doc(&id)?;
        let key = self.cms.key();
        let to = turned(&d.content, k, back, over, key)?;
        let draft = d.draft.as_ref().map(|d| turned(d, k, back, over, key)).transpose()?;
        let turn = k.fields.get(VISIBLE).map(|p| if back { p.was == true } else { p.new == true });
        let online = turn.unwrap_or(d.online);
        let going = |c: &Json| k.aside.get(GOING) == Some(&state(c));
        let cut = going(&d.content) || d.draft.as_ref().is_some_and(going);
        let changes = to != d.content || draft != d.draft;
        if d.always && online != d.online {
            return no("state");
        }
        if online {
            if d.archived {
                return no("state");
            }
            // Someone else's changes would go online with ours. Ours alone, left by a sending that was cut, are none;
            // nor are those of a content that this very change makes visible, unless it was hidden by it.
            if d.beside && !cut && !over && d.online {
                return no("beside");
            }
            if back && !d.online && !over && k.aside.get("hid").is_some_and(|h| *h != state(&d.content)) {
                return no("beside");
            }
        }
        if changes || online != d.online || online && d.beside || self.cms.left(&d) {
            if online {
                k.aside.insert(GOING.into(), state(draft.as_ref().unwrap_or(&to)));
                self.book.put(k.clone());
                self.book.save()?
            }
            self.cms.write(&d, &to, draft.as_ref(), online)?
        }
        k.aside.remove(GOING);
        if back {
            return Ok(());
        }
        // As the tool writes it: undoing compares with that.
        let now = self.doc(&id)?;
        for (n, p) in k.fields.iter_mut().filter(|f| f.0 != VISIBLE && !f.0.starts_with(ORDER)) {
            let now = held(&now.content, n, key);
            if !now.is_null() {
                p.new = now
            }
        }
        for (n, b) in k.aside.iter_mut() {
            if let Some(now) = n.strip_prefix(BODY).and_then(|at| find(&now.content, at, key)) {
                *b = now.to_string()
            }
        }
        if turn == Some(false) {
            k.aside.insert("hid".into(), state(&now.content));
        }
        Ok(())
    }

    /// Puts a content that was only here where it goes, or takes it away again.
    fn bring_new(&mut self, k: &mut Kept, d: Doc, back: bool, over: bool) -> Result<(), Trouble> {
        if back {
            let Some(d) = self.cms.read(&[k.item.clone()])?.pop() else { return Ok(()) };
            if !over && k.aside.get(CAME) != Some(&state(&d.content)) {
                return no("conflict");
            }
            return self.cms.erase(&d);
        }
        let to = turned(&d.content, k, false, over, self.cms.key())?;
        k.item = self.cms.add(&d, &to)?;
        // It is there now: whatever breaks from here, it is not added twice.
        k.live = true;
        self.book.put(k.clone());
        self.book.save()?;
        let now = self.cms.read(&[k.item.clone()])?.pop().map_or(Json::Null, |d| d.content);
        k.aside.insert(CAME.into(), state(&now));
        Ok(())
    }

    /// The page of the site that shows a content.
    fn address(&mut self, d: &Doc) -> Result<String, Trouble> {
        let own = self.place()?.address;
        let site = if self.site.is_empty() { own } else { self.site.clone() };
        let Some(path) = d.path.as_ref() else { return Ok(String::new()) };
        // The tool can know better than anyone; it is only believed for a page visitors have.
        if path.starts_with("https://") || path.starts_with("http://") {
            return Ok(path.clone());
        }
        if site.is_empty() {
            return Ok(String::new());
        }
        let path = path.trim_matches('/');
        // Some know the whole path; the others only have its end, and the site says where it puts it.
        if self.cms.whole() || path.is_empty() {
            return Ok(if path.is_empty() || path == "home" { format!("{site}/") } else { format!("{site}/{path}") });
        }
        if self.addresses.is_none() {
            self.addresses = Some(marks::sitemap(self.cms.net(), &site)?)
        }
        let end = format!("/{path}");
        let its = |a: &&String| a.split(['?', '#']).next().is_some_and(|a| a.trim_end_matches('/').ends_with(&end));
        let mut found = self.addresses.iter().flatten().filter(its);
        Ok(match (found.next(), found.next()) {
            (Some(a), None) => a.clone(),
            // Two pages end the same way: the kind of content is often in the address, `blog-post` in `/blog/`.
            (Some(a), Some(b)) => {
                let words: Vec<String> = spoken(&d.list).to_lowercase().split(' ').map(Into::into).collect();
                let mut near = [a, b].into_iter().chain(found).filter(|a| words.iter().any(|w| w.len() > 2 && a.to_lowercase().contains(&format!("/{w}"))));
                match (near.next(), near.next()) {
                    (Some(a), None) => a.clone(),
                    _ => String::new(),
                }
            }
            _ => String::new(),
        })
    }
    fn page(&mut self, item: Option<&str>) -> Result<Page, Trouble> {
        let own = self.place()?.address;
        let site = if self.site.is_empty() { own } else { self.site.clone() };
        let first = item.map(|i| self.whole(i)).transpose()?;
        let address = match &first {
            // In another language it has another address, which nothing says.
            Some(r) if tongue_of(&r.id).1.is_some() => String::new(),
            Some(r) => self.address(&r.doc.clone())?,
            None => format!("{site}/"),
        };
        let mut page = Page { address: address.clone(), read: address.clone(), ..Page::default() };
        if let Some(r) = &first {
            page.parts.insert(r.id.clone(), self.part(r));
        }
        if site.is_empty() || address.is_empty() {
            return Ok(page);
        }
        let html = match marks::fetched(self.cms.net(), &address) {
            // The site has no such page, or not for visitors: the content can be changed all the same.
            Err(Trouble::Over | Trouble::Net(kalka_net::Error::Status(..))) if first.is_some() => {
                page.read = String::new();
                return Ok(page);
            }
            h => h?,
        };
        let shown = marks::Shown::read(&html);
        // The home page: what it says of its contents, or the one that has no address of its own but this.
        let mut wait: Vec<String> = shown.told.iter().map(|t| t.item.clone()).collect();
        if first.is_none() && wait.is_empty() {
            for list in self.place()?.lists.iter().map(|l| l.id.clone()).collect::<Vec<_>>() {
                let (rows, _) = self.cms.rows(&list, "", 1)?;
                if let Some(b) = rows.into_iter().find(|b| matches!(b.address.trim_matches('/'), "home" | "index")) {
                    wait.push(b.id);
                    break;
                }
            }
        }
        // Then what these name: a section, an author.
        let mut done: BTreeSet<String> = first.iter().map(|r| r.id.clone()).collect();
        if let Some(r) = &first {
            wait.extend(self.below(r))
        }
        while !wait.is_empty() && done.len() < TOGETHER {
            let mut next: Vec<String> = vec![];
            for i in wait.drain(..) {
                if done.len() < TOGETHER && done.insert(i.clone()) {
                    next.push(i)
                }
            }
            for d in if next.is_empty() { vec![] } else { self.cms.read(&next)? } {
                let id = d.id.clone();
                done.insert(id.clone());
                if page.parts.contains_key(&id) {
                    continue;
                }
                let r = self.with(&id, d)?;
                wait.extend(self.below(&r));
                page.parts.insert(id.clone(), self.part(&r));
                self.seen.insert(id, r);
            }
        }
        let known: Vec<marks::Known> = page.parts.iter().filter_map(|(id, p)| Some(marks::Known { id, part: p, read: self.seen.get(id)?, first: item == Some(id) })).collect();
        let (html, used) = shown.marked(&known);
        page.parts.retain(|id, _| used.contains(id) || item == Some(id));
        page.html = Some(html);
        Ok(page)
    }
    /// The contents a content names.
    fn below(&self, r: &Read) -> Vec<String> {
        let items = r.layout.slots.iter().filter(|s| matches!(s.kind, Kind::Items { .. }));
        items.flat_map(|s| self.cms.names(&s.kind, find(&r.content, &s.field.id, self.cms.key()).unwrap_or(&Json::Null))).filter(|i| r.about.contains_key(i)).collect()
    }
    fn brief(&self, b: Brief) -> Brief {
        let k = self.book.waiting(&b.id);
        let title = k.map_or(b.title, |k| k.title.clone());
        let base = if self.site.is_empty() { self.place.as_ref().map(|p| p.address.clone()).unwrap_or_default() } else { self.site.clone() };
        // Only an address that is whole is one.
        let address = if b.address.starts_with("http") { b.address.clone() } else if self.cms.whole() && !base.is_empty() && !b.address.is_empty() && !b.draft { format!("{base}/{}", b.address.trim_start_matches('/')) } else { String::new() };
        Brief { title, waiting: k.is_some(), address, ..b }
    }
}
/// A content that is only here, for the book.
fn kept_as(d: &Doc) -> String {
    json!({ "id": d.id, "list": d.list, "title": d.title, "content": d.content, "more": d.more }).to_string()
}
fn new_one(k: &Kept) -> Option<Doc> {
    let v: Json = serde_json::from_str(k.aside.get(NEW)?).ok()?;
    Some(Doc { id: s(&v["id"]), list: s(&v["list"]), title: s(&v["title"]), content: v["content"].clone(), more: v["more"].clone(), always: true, ..Doc::default() })
}
fn refused(c: Cannot) -> Trouble {
    Trouble::Refused(code(c).into(), String::new())
}

impl Platform for Headless {
    fn site(&mut self) -> Result<Site, Trouble> {
        self.book.load()?;
        (self.place, self.seen, self.called, self.addresses) = Default::default();
        let p = self.place()?;
        let address = if self.site.is_empty() { p.address } else { self.site.clone() };
        Ok(Site { tool: self.cms.name().into(), name: p.name, address, person: String::new(), may: p.may, lists: p.lists, colors: vec![], fonts: vec![], makers: vec![], components: vec![] })
    }
    fn list(&mut self, list: &str, search: &str, page: usize) -> Result<Briefs, Trouble> {
        self.ready()?;
        if !self.place()?.lists.iter().any(|l| l.id == list) {
            return no("gone");
        }
        let (rows, all) = self.cms.rows(list, search.trim(), page.max(1))?;
        let language = self.place()?.tongues.first().map(|t| t.1.clone()).unwrap_or_default();
        // Those that are only here yet come first.
        let words = search.trim().to_lowercase();
        let own = self.book.kept.iter().rev().filter(|k| page < 2 && !k.live && k.of.is_empty() && k.title.to_lowercase().contains(&words)).filter_map(new_one).filter(|d| d.list == list);
        let own: Vec<Brief> = own.map(|d| Brief { id: d.id, title: d.title, draft: true, ..Brief::default() }).collect();
        let items = own.into_iter().chain(rows).map(|b| { let b = self.brief(b); Brief { language: if b.language.is_empty() { language.clone() } else { b.language }, ..b } });
        Ok(Briefs { items: items.collect(), pages: all.div_ceil(PER_PAGE).max(1) })
    }
    fn item(&mut self, id: &str) -> Result<Item, Trouble> {
        self.ready()?;
        let r = self.whole(id)?;
        let p = self.part(&r);
        let (of, tongue) = tongue_of(id);
        let tongues = self.place()?.tongues;
        let named = |t: Option<&str>| tongues.iter().enumerate().find(|(i, a)| t.map_or(*i == 0, |t| a.0 == t)).map(|t| t.1.1.clone()).unwrap_or_default();
        let translations = tongues.iter().enumerate().filter(|(i, t)| tongue.map_or(*i != 0, |k| t.0 != k)).map(|(i, t)| {
            let id = if i == 0 { of.to_string() } else { format!("{of}:{}", t.0) };
            Brief { title: p.title.clone(), draft: !r.doc.online, waiting: self.book.waiting(&id).is_some(), language: t.1.clone(), id, ..Brief::default() }
        });
        let translations = translations.collect();
        let address = if r.doc.online && self.cms.whole() && tongue.is_none() { self.address(&r.doc)? } else { String::new() };
        Ok(Item { id: r.id, edit: String::new(), list: r.doc.list, title: p.title, address, version: p.version, fields: p.fields, options: p.options, variants: p.variants, language: named(tongue), translations })
    }
    fn open(&mut self, item: Option<&str>) -> Result<Page, Trouble> {
        self.ready()?;
        self.page(item)
    }
    fn add(&mut self, page: &mut Page, item: &str) -> Result<(), Trouble> {
        self.ready()?;
        let r = self.whole(item)?;
        page.parts.insert(item.into(), self.part(&r));
        Ok(())
    }
    fn create(&mut self, list: &str, title: &str) -> Result<Change, Trouble> {
        self.ready()?;
        let title = plain(title);
        if title.is_empty() {
            return no("value");
        }
        if !self.place()?.lists.iter().any(|l| l.id == list && l.grows) {
            return no("type");
        }
        let id = self.book.number();
        let fields = [(VISIBLE.to_string(), Pair { was: json!(false), new: json!(true) })].into();
        if let Some(d) = self.cms.blank(list, &title) {
            return self.done(Kept { id, item: d.id.clone(), title, fields, aside: [(NEW.to_string(), kept_as(&d))].into(), ..Kept::default() });
        }
        let item = self.cms.make(list, &title)?;
        let made = self.doc(&item)?.version;
        self.done(Kept { id, item, title, made, fields, ..Kept::default() })
    }
    fn vary(&mut self, item: &str, options: &[(String, String)]) -> Result<Change, Trouble> {
        self.ready()?;
        let r = self.whole(item)?;
        let (all, variants) = self.variants(&r);
        if variants.is_empty() || all.is_empty() {
            return no("type");
        }
        let options: Vec<(String, String)> = options.iter().map(|(n, v)| (n.clone(), v.trim().to_string())).collect();
        // Its options in the order of the product, each once, and not those of another.
        let mine: Option<Vec<(String, String)>> = all.iter().map(|o| options.iter().find(|(n, v)| *n == o.name && !v.is_empty()).cloned()).collect();
        let Some(mine) = mine.filter(|m| m.len() == options.len()) else { return no("value") };
        if variants.iter().any(|v| v.options.len() == mine.len() && v.options.iter().all(|o| mine.contains(o))) {
            return no("value");
        }
        let d = self.cms.form(&r.doc, &mine)?;
        let title = format!("{}, {}", self.title(&r), mine.iter().map(|o| o.1.as_str()).collect::<Vec<_>>().join(", "));
        let id = self.book.number();
        let fields = [(VISIBLE.to_string(), Pair { was: json!(false), new: json!(true) })].into();
        self.done(Kept { id, item: d.id.clone(), title, of: r.id, options: mine, fields, aside: [(NEW.to_string(), kept_as(&d))].into(), ..Kept::default() })
    }
    fn plan(&self, page: &Page, edits: &[Edit]) -> Vec<Planned> {
        let mut gone = vec![];
        edits.iter().map(|e| self.one(page, e, &mut gone)).collect()
    }
    fn send(&mut self, page: &Page, edits: &[Edit]) -> Result<Vec<Sent>, Trouble> {
        self.ready()?;
        let mut by: Vec<(String, String, Vec<&Edit>)> = vec![];
        for (e, w) in edits.iter().zip(self.plan(page, edits)) {
            let w = w.map_err(refused)?;
            match by.iter_mut().find(|b| b.0 == w.item) {
                Some(b) => b.2.push(e),
                None => by.push((w.item, w.title, vec![e])),
            }
        }
        Ok(by.into_iter().map(|(item, title, edits)| Sent { done: self.prepare(page, &item, &edits), item, title, left: vec![] }).collect())
    }
    fn changes(&mut self, live: bool) -> Result<Vec<Change>, Trouble> {
        self.book.load()?;
        Ok(self.book.kept.iter().rev().filter(|k| k.live == live).map(Kept::change).collect())
    }
    fn publish(&mut self, change: &str, over: bool) -> Result<Change, Trouble> {
        self.ready()?;
        let Some(mut k) = self.book.find(change, false).cloned() else { return no("state") };
        self.bring(&mut k, false, over)?;
        k.live = true;
        self.done(k)
    }
    fn undo(&mut self, change: &str, over: bool) -> Result<Change, Trouble> {
        self.ready()?;
        let Some(mut k) = self.book.find(change, true).cloned() else { return no("state") };
        self.bring(&mut k, true, over)?;
        self.book.drop(k.id);
        self.book.save()?;
        k.live = false;
        Ok(k.change())
    }
    fn discard(&mut self, change: &str) -> Result<(), Trouble> {
        self.ready()?;
        let Some(mut k) = self.book.find(change, false).cloned() else { return no("state") };
        if k.aside.contains_key(NEW) {
            self.book.drop(k.id);
            return self.book.save();
        }
        if k.aside.contains_key(GOING) {
            // It was written there, and is not online: it goes back first.
            self.bring(&mut k, true, false)?
        }
        if !k.made.is_empty() {
            match self.doc(&k.item) {
                // The one made for this change goes with it, unless someone worked on it since.
                Ok(d) if d.version == k.made && !d.online => self.cms.erase(&d)?,
                Ok(_) => {}
                Err(Trouble::Refused(c, _)) if c == "gone" => {}
                Err(e) => return Err(e),
            }
        }
        self.book.drop(k.id);
        self.book.save()
    }
    fn upload(&mut self, name: &str, bytes: &[u8], alt: &str) -> Result<There, Trouble> {
        let Some(kind) = crate::kind_of_picture(bytes) else { return no("value") };
        let name: String = name.chars().map(|c| if c.is_ascii_alphanumeric() || ".-_".contains(c) { c } else { '-' }).collect();
        // The end of a long name says what it is.
        let there = self.cms.upload(&name[name.len().saturating_sub(90)..], kind, bytes, alt)?;
        self.called.insert(there.id.clone(), About { title: String::new(), address: there.address.clone(), alt: there.alt.clone() });
        Ok(there)
    }
}

/// The values whose form is the same everywhere; nothing for those each tool has its own way of writing.
fn usual(kind: &Kind, like: &Value, raw: &Json) -> Option<Value> {
    let words = || raw.as_array().into_iter().flatten().filter_map(|v| v.as_str()).map(String::from).collect::<Vec<_>>();
    Some(match (kind, like) {
        (Kind::Text, _) => Value::Text(s(raw)),
        (Kind::Rich(d, _), _) => Value::Rich(rich::html(*d, raw)),
        (Kind::Number { .. }, _) => Value::Number(raw.as_f64().or_else(|| raw.as_str()?.trim().parse().ok())),
        (Kind::Yes, _) => Value::Yes(*raw == true),
        (Kind::Price(c), _) => Value::Price(s(raw), c.clone()),
        (Kind::Day, _) => Value::Date(s(raw).chars().take(10).collect()),
        (Kind::Choice, Value::Choice(_, all)) => Value::Choice(s(raw), all.clone()),
        (Kind::Several, Value::Several(_, all)) => Value::Several(words(), all.clone()),
        (Kind::Blocks | Kind::Other, _) => Value::Other(if raw.is_null() { String::new() } else { raw.to_string().chars().take(200).collect() }),
        _ => return None,
    })
}
fn usual_raw(kind: &Kind, was: &Json, v: &Value) -> Option<Json> {
    // Emptied, a field is not there any more: that is how these tools say it.
    let words = |t: &str| if t.is_empty() { if was.is_string() { json!("") } else { Json::Null } } else { json!(t) };
    Some(match (kind, v) {
        (Kind::Text, Value::Text(t)) | (Kind::Day, Value::Date(t)) | (Kind::Choice, Value::Choice(t, _)) => words(t),
        (Kind::Rich(rich::Dialect::Contentful | rich::Dialect::Sanity | rich::Dialect::Wix, _), Value::Rich(h)) if h.trim().is_empty() => Json::Null,
        (Kind::Rich(d, _), Value::Rich(h)) => rich::written(*d, was, h)?,
        (Kind::Number { .. }, Value::Number(None)) => words(""),
        (Kind::Number { words, whole }, Value::Number(Some(n))) => {
            if *whole && n.fract() != 0.0 || n.abs() > 9e15 {
                return None;
            }
            let n = if n.fract() == 0.0 { json!(*n as i64) } else { json!(n) };
            if *words { json!(n.to_string()) } else { n }
        }
        (Kind::Price(_), Value::Price(p, _)) => words(p),
        (Kind::Yes, Value::Yes(y)) => json!(y),
        (Kind::Several, Value::Several(all, _)) => json!(all),
        _ => return None,
    })
}
/// The body of a form with a file, which comes last.
fn form(fields: &[(String, String)], name: &str, kind: &str, bytes: &[u8], cut: &str) -> Vec<u8> {
    let mut body = vec![];
    for (n, v) in fields {
        body.extend(format!("--{cut}\r\ncontent-disposition: form-data; name=\"{n}\"\r\n\r\n{v}\r\n").bytes())
    }
    body.extend(format!("--{cut}\r\ncontent-disposition: form-data; name=\"file\"; filename=\"{name}\"\r\ncontent-type: {kind}\r\n\r\n").bytes());
    body.extend(bytes);
    body.extend(format!("\r\n--{cut}--\r\n").bytes());
    body
}
/// The contents of a value, and how many of them this account does not see, or are gone.
fn items(ids: &[String], about: &BTreeMap<String, About>) -> (Value, usize) {
    let all: Vec<(String, String)> = ids.iter().filter_map(|i| Some((i.clone(), about.get(i)?.title.clone()))).collect();
    let lost = ids.len() - all.len();
    (Value::Items(all), lost)
}
/// The contents to write: those this account does not see stay, after the others.
fn chosen(was: &[String], v: &[(String, String)], about: &BTreeMap<String, About>) -> Vec<String> {
    v.iter().map(|i| i.0.clone()).chain(was.iter().filter(|i| !about.contains_key(*i)).cloned()).collect()
}
/// `2026-12-31T18:30+01:00` as one reads it: the hour is that of the place it says.
fn instant(t: &str) -> String {
    match (t.get(..10), t.get(11..16)) {
        (Some(d), Some(h)) => format!("{d} {h}{}", t.get(16..19).filter(|s| s.starts_with(':')).unwrap_or(":00")),
        (Some(d), None) => format!("{d} 00:00:00"),
        _ => String::new(),
    }
}
/// The same back, as precise as it was and where it was.
fn stamped(was: &str, t: &str, usual: &str) -> Json {
    if t.is_empty() {
        return Json::Null;
    }
    let like = if was.len() > 16 { was } else { usual };
    let end = like.get(16..).unwrap_or_default();
    match end.strip_prefix(':') {
        Some(e) => json!(format!("{}T{}{}", &t[..10], &t[11..], e.get(2..).unwrap_or_default())),
        None => json!(format!("{}T{}{end}", &t[..10], &t[11..16])),
    }
}
/// The choices of a field that has none of its own: what it holds, to take some away.
fn itself(raw: &Json) -> Vec<(String, String)> {
    raw.as_array().into_iter().flatten().filter_map(|v| v.as_str()).map(|v| (v.into(), v.into())).collect()
}
/// A number a tool gives as one, or as words.
fn number(v: &Json) -> Option<f64> {
    v.as_f64().or_else(|| v.as_str()?.trim().parse().ok())
}
/// What the blocks of a tool are known by, from how its texts are.
fn named(d: Dialect) -> &'static str {
    match d {
        Dialect::Storyblok => "_uid",
        Dialect::Contentful => "sys",
        Dialect::Sanity => "_key",
        Dialect::Wix | Dialect::Html => "id",
    }
}
/// Whether a tool that only lets some things in a text takes this one: nothing new may come that they would refuse.
fn lets(all: &Json, before: &BTreeSet<String>, after: &BTreeSet<String>) -> bool {
    all.as_array().is_none_or(|all| after.difference(before).all(|n| all.iter().any(|a| a == n.as_str())))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_spoken_and_keys_are_new() {
        for (n, to) in [("hero_title", "Hero title"), ("heroTitle", "Hero title"), ("SEO", "Seo"), ("body2Text", "Body2 text"), ("_x", "X")] {
            assert_eq!(spoken(n), to)
        }
        let u = uuid();
        assert_eq!((u.len(), u.matches('-').count()), (36, 4));
        assert_ne!(u, uuid());
    }
    #[test]
    fn a_change_goes_and_comes_back_whatever_moved_meanwhile() {
        let b = |k: &str, t: &str| json!({ "_uid": k, "t": t });
        let live = json!({ "body": [b("a", "1"), b("b", "2"), b("c", "3")], "x": null });
        let mut k = Kept::default();
        // `b` goes away, `a` is copied after itself, `c` says something else.
        let new = json!([b("a", "1"), b("n", "1"), b("c", "3")]);
        Headless::reorder(&mut k, &live, "body", &new, "_uid");
        k.aside.insert("body:body/[n]".into(), b("n", "new").to_string());
        Headless::note(&mut k, &live, "body/[c]/t", &json!("4"), "_uid");
        Headless::note(&mut k, &live, "x", &json!("y"), "_uid");
        let there = turned(&live, &k, false, false, "_uid").unwrap();
        assert_eq!(there, json!({ "body": [b("a", "1"), b("n", "new"), b("c", "4")], "x": "y" }));
        assert_eq!(turned(&there, &k, false, false, "_uid").unwrap(), there, "twice is once");
        assert_eq!(turned(&there, &k, true, false, "_uid").unwrap(), live);
        // Someone changed the block that goes away, or added one.
        let refuses = |live: &Json| matches!(turned(live, &k, false, false, "_uid"), Err(Trouble::Refused(c, _)) if c == "conflict");
        assert!(refuses(&json!({ "body": [b("a", "1"), b("b", "other"), b("c", "3")], "x": null })));
        let more = json!({ "body": [b("a", "1"), b("b", "2"), b("c", "3"), b("d", "theirs")], "x": null });
        assert!(refuses(&more));
        assert_eq!(turned(&more, &k, false, true, "_uid").unwrap()["body"][3], b("d", "theirs"), "even over, theirs stays");
        // Back where it was, nothing is left to do.
        Headless::reorder(&mut k, &live, "body", &live["body"].clone(), "_uid");
        assert_eq!(k.fields.keys().collect::<Vec<_>>(), ["body/[c]/t", "x"]);
        assert!(k.aside.is_empty());
    }
}
