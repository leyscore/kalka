// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A document and what everyone in the room knows of it, kept the same both ways.
use crate::change::{Change, Key, Kid, Set, Stamp, Whose};
use crate::parts::{self, Cut, cut_of};
use crate::up_to::UpTo;
use crate::word::row;
use kalka_doc::{Attr, Change as Did, Cursor, Doc, Id, Kind, NONE, Name, Page, Said, name};
use serde_json::{Value, json};
use std::collections::hash_map::Entry;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Arc;

/// What holds the pages.
const PAGES: Kid = Kid::MAX;
/// No clock goes that far: a stranger's would stop everyone's.
const LAST: u64 = 1 << 60;

/// A node, as the room knows it.
struct Known {
    /// `NONE` once it became words of a text here: someone else may still move it as a layer.
    id: Id,
    kind: Kind,
    born: Stamp,
    /// When it was put where it is; `None` before it was put anywhere.
    at: Option<Stamp>,
    parent: Kid,
    word: Box<str>,
    tag: Name,
    attrs: Box<[Attr]>,
    /// It is one thing to a person, such as a text: what it holds is a value of its own.
    closed: bool,
}

/// What was said about a value since its node was made.
#[derive(Default)]
struct Later {
    whole: Option<Stamp>,
    parts: BTreeMap<String, Part>,
}
struct Part {
    stamp: Stamp,
    value: Option<String>,
    /// The text did not have it: it goes after what was added before.
    added: bool,
}

/// What came with the changes of others.
#[derive(Default)]
pub struct Got {
    /// Pictures and fonts, by their paths in the document's folder.
    pub assets: Vec<(Arc<str>, Arc<[u8]>)>,
    /// Those only the file on the server has.
    pub in_file: Vec<Arc<str>>,
}

pub struct Mirror {
    /// Who this copy is, among those in the room.
    by: u32,
    clock: u64,
    count: u32,
    /// By `Id`, `0` for a node of which nobody was told.
    kids: Vec<Kid>,
    nodes: HashMap<Kid, Known>,
    /// Taken out before this copy came.
    gone: HashMap<Kid, Stamp>,
    /// What keys other than attributes and tags say now.
    values: HashMap<Key, Arc<str>>,
    later: HashMap<Key, Later>,
    assets: HashMap<Arc<str>, (Stamp, Option<Arc<[u8]>>)>,
    /// Texts others changed while the person types in them, with what they were.
    held: HashMap<Kid, String>,
    cursor: Cursor,
    arrived: Vec<Id>,
    /// Those that came back to a page with the changes at hand.
    raised: HashSet<Kid>,
    out: Vec<Change>,
}

impl Mirror {
    fn new(by: u32) -> Mirror {
        Mirror {
            by,
            clock: 0,
            count: 0,
            kids: vec![],
            nodes: HashMap::new(),
            gone: HashMap::new(),
            values: HashMap::new(),
            later: HashMap::new(),
            assets: HashMap::new(),
            held: HashMap::new(),
            cursor: Cursor::default(),
            arrived: vec![],
            raised: HashSet::new(),
            out: vec![],
        }
    }
    /// The first in a room, from the document's file. Two people who open the same file at once say the
    /// same thing, so that nothing is there twice.
    pub fn first(d: &Doc, by: u32) -> (Mirror, Vec<Change>) {
        let mut m = Mirror::new(0);
        m.everything(d);
        m.settle_all(d);
        m.cursor = d.cursor();
        m.by = by.max(1);
        m.count = 0;
        let out = std::mem::take(&mut m.out);
        (m, out)
    }
    /// The document of a room that has one: `None` when it has no page.
    pub fn open(all: &[Change], by: u32) -> Option<(Doc, Mirror)> {
        let mut m = Mirror::new(by.max(1));
        let mut d = Doc::new();
        m.apply(&mut d, all, None);
        if d.pages().is_empty() {
            return None;
        }
        d.start_history();
        m.cursor = d.cursor();
        // Far from the ids of the others, and short enough to be a whole number for everyone.
        d.start_ids((u64::from(by.max(1)) << 20) + 10);
        Some((d, m))
    }

    // ---- what is known

    fn kid(&self, id: Id) -> Kid {
        self.kids.get(id as usize).copied().unwrap_or(0)
    }
    fn set_kid(&mut self, id: Id, kid: Kid) {
        if self.kids.len() <= id as usize {
            self.kids.resize(id as usize + 1, 0)
        }
        self.kids[id as usize] = kid
    }
    /// The layer others call so, when this copy has it.
    pub fn id_of(&self, kid: Kid) -> Option<Id> {
        self.nodes.get(&kid).map(|n| n.id).filter(|i| *i != NONE)
    }
    /// How to call a layer to others: the nearest one they know.
    pub fn kid_of(&self, d: &Doc, id: Id) -> Option<Kid> {
        d.up(id).map(|i| self.kid(i)).find(|k| *k != 0)
    }
    /// Whether it is on a page, and was already when these changes began.
    fn is_live(&self, mut kid: Kid) -> bool {
        // Two that were put in each other while both were on no page go round for ever.
        for _ in 0..=self.nodes.len() {
            let Some(n) = self.nodes.get(&kid).filter(|_| !self.raised.contains(&kid)) else { return false };
            if n.parent == PAGES {
                return self.page(kid)["gone"] != true;
            }
            kid = n.parent
        }
        false
    }
    /// A stamp after every other one: two things said at once stand in the same order for everyone.
    fn now(&mut self) -> Stamp {
        if self.by == 0 {
            return Stamp::default();
        }
        self.clock += 1;
        Stamp { at: self.clock, by: self.by }
    }
    fn push(&mut self, stamp: Stamp, set: Set) {
        self.out.push(Change { stamp, set })
    }

    // ---- values

    fn current(&self, key: &Key) -> Option<Arc<str>> {
        match key {
            Key::Attr(k, n) => self.nodes.get(k)?.attrs.iter().find(|a| a.name == *n).map(|a| a.value.clone()),
            Key::Tag(k) => Some(self.nodes.get(k)?.tag.text().into()),
            _ => self.values.get(key).cloned(),
        }
    }
    fn set_current(&mut self, key: &Key, value: Option<Arc<str>>) {
        match key {
            Key::Attr(k, n) => {
                let Some(node) = self.nodes.get_mut(k) else { return };
                let mut all = std::mem::take(&mut node.attrs).into_vec();
                match (all.iter().position(|a| a.name == *n), value) {
                    (Some(i), Some(v)) => all[i].value = v,
                    (Some(i), None) => {
                        all.remove(i);
                    }
                    (None, Some(value)) => all.push(Attr { name: *n, value }),
                    (None, None) => {}
                }
                node.attrs = all.into()
            }
            Key::Tag(k) => {
                if let (Some(n), Some(v)) = (self.nodes.get_mut(k), value) {
                    n.tag = Name::of(&v)
                }
            }
            _ => {
                self.values.insert(key.clone(), value.unwrap_or_default());
            }
        }
    }
    /// Takes in something said about a value, by anyone. Whether the value is another one now.
    fn hear(&mut self, key: &Key, stamp: Stamp, part: Option<(&str, bool)>, value: Option<&str>) -> bool {
        let cut = cut_of_key(key);
        // Its birth said what these were.
        let since = match (key.whose(), key) {
            (Whose::Node(k), Key::Attr(..) | Key::Tag(_) | Key::Words(_) | Key::Inside(_)) => match self.nodes.get(&k) {
                Some(n) => Some(n.born),
                None => return false,
            },
            (Whose::Node(k), _) if !self.nodes.contains_key(&k) => return false,
            _ => None,
        };
        let old = self.current(key);
        let later = self.later.entry(key.clone()).or_default();
        if later.whole.or(since).is_some_and(|w| w >= stamp) {
            return false;
        }
        let mut text = match part {
            None => {
                later.whole = Some(stamp);
                later.parts.retain(|_, p| p.stamp > stamp);
                value.map(str::to_string)
            }
            Some(_) if cut == Cut::Whole => return false,
            Some((path, added)) => {
                if later.parts.iter().any(|(p, l)| l.stamp >= stamp && (p == path || parts::is_in(path, p))) {
                    return false;
                }
                later.parts.retain(|p, l| l.stamp > stamp || !parts::is_in(p, path));
                let t = old.as_deref().unwrap_or("");
                let mut all = vec![(path.to_string(), value.map(Into::into))];
                if added {
                    all.insert(0, (path.into(), None))
                }
                later.parts.insert(path.into(), Part { stamp, value: value.map(Into::into), added });
                Some(parts::patch(cut, t, &all))
            }
        };
        // What was said after this, and would not come out the same when this comes last.
        let after: Vec<&String> = later.parts.iter().filter(|(_, l)| l.stamp > stamp && l.added).map(|p| p.0).collect();
        let is_after = |p: &String| after.iter().any(|a| *a == p || parts::is_in(p, a));
        let mut rest: Vec<(&String, &Part)> = later.parts.iter().filter(|(p, l)| l.stamp > stamp && part.is_none_or(|(path, added)| added && is_after(p) || parts::is_in(p, path))).collect();
        rest.sort_by_key(|p| p.1.stamp);
        if !rest.is_empty() {
            let all: Vec<parts::Part> = rest.into_iter().flat_map(|(p, l)| l.added.then(|| (p.clone(), None)).into_iter().chain([(p.clone(), l.value.clone())])).collect();
            text = Some(parts::patch(cut, text.as_deref().unwrap_or(""), &all))
        }
        if cut == Cut::Style && text.as_deref() == Some("") {
            text = None
        }
        let is_new = old.as_deref() != text.as_deref();
        if is_new {
            self.set_current(key, text.map(Into::into))
        }
        is_new
    }
    /// This person made a value another one.
    fn say(&mut self, key: Key, new: Option<&str>) {
        let old = self.current(&key);
        if old.as_deref() == new {
            return;
        }
        let cut = cut_of_key(&key);
        let all = new.and_then(|n| parts::diff(cut, old.as_deref().unwrap_or(""), n)).filter(|p| !p.is_empty() && old.is_some() | (cut == Cut::Style));
        let all: Vec<(Option<String>, bool, Option<Arc<str>>)> = match all {
            Some(all) => {
                let is_added = |p: &str, v: &Option<String>| v.is_some() && parts::get(cut, old.as_deref().unwrap_or(""), p).is_none();
                all.into_iter().map(|(p, v)| (Some(p.clone()), is_added(&p, &v), v.map(Into::into))).collect()
            }
            None => vec![(None, false, new.map(Into::into))],
        };
        for (part, added, value) in all {
            let stamp = self.now();
            self.hear(&key, stamp, part.as_deref().map(|p| (p, added)), value.as_deref());
            self.push(stamp, Set::Value { key: key.clone(), part, added, value })
        }
        // To the letter, whatever the parts gave.
        self.set_current(&key, new.map(Into::into))
    }

    // ---- what this person did

    /// What the person changed since the last time, for the others.
    pub fn changes(&mut self, d: &Doc) -> Vec<Change> {
        let log = d.changes_since(self.cursor);
        if !log.is_empty() {
            if d.knows_since(self.cursor) { self.follow(d, log) } else { self.everything(d) }
            self.settle_all(d);
            self.cursor = d.cursor();
            self.raised.clear()
        }
        std::mem::take(&mut self.out)
    }
    fn follow(&mut self, d: &Doc, log: &[Did]) {
        let (mut touched, mut left, mut placed) = (vec![], vec![], vec![]);
        let (mut pages, mut texts) = (false, false);
        for c in log {
            match *c {
                Did::Attr(n, _) | Did::Text(n) => touched.push(n),
                Did::Inserted { node, parent } => {
                    self.arrived.push(node);
                    touched.push(parent)
                }
                Did::Removed { node, parent } => {
                    left.push(node);
                    touched.push(parent)
                }
                Did::Placed(n) => placed.push(n),
                Did::Pages => pages = true,
                Did::TextFile | Did::All => texts = true,
            }
        }
        if pages {
            self.say_pages(d)
        }
        self.say_gone(d, left.into_iter());
        // Whether a layer is a text depends on what is in it: those above are asked too, and first.
        let (mut seen, mut units) = (HashSet::new(), vec![]);
        for n in touched {
            let mut up: Vec<Id> = d.up(n).skip_while(|i| self.kid(*i) == 0).collect();
            if up.last().is_some_and(|t| d.node(*t).kind() == Kind::Body) {
                up.reverse();
                units.extend(up.into_iter().filter(|i| seen.insert(*i)))
            }
        }
        for u in units {
            self.look_at(d, u)
        }
        for n in placed {
            self.say_place(d, n)
        }
        if texts {
            self.say_texts(d)
        }
    }
    fn everything(&mut self, d: &Doc) {
        self.say_texts(d);
        self.say_pages(d);
        let all: Vec<Id> = self.nodes.values().map(|n| n.id).collect();
        self.say_gone(d, all.into_iter());
        for p in d.pages() {
            self.look_into(d, p.body)
        }
    }
    fn settle_all(&mut self, d: &Doc) {
        while !self.arrived.is_empty() {
            let all = std::mem::take(&mut self.arrived);
            let mut new: HashSet<Id> = all.iter().copied().collect();
            for n in all {
                let Some(p) = d.parent(n).filter(|_| new.contains(&n)) else { continue };
                // In something new, or in a text, it is told of with it.
                if self.nodes.get(&self.kid(p)).is_some_and(|k| !k.closed) {
                    self.settle(d, n, p, &mut new)
                }
            }
        }
    }
    /// Gives a place to a node that came, with those beside it that came too.
    fn settle(&mut self, d: &Doc, n: Id, parent: Id, new: &mut HashSet<Id>) {
        let pk = self.kid(parent);
        let is_new = |m: &Mirror, new: &HashSet<Id>, c: Id| new.contains(&c) || m.nodes.get(&m.kid(c)).is_none_or(|k| k.parent != pk);
        let mut first = n;
        while let Some(p) = d.prev(first).filter(|p| is_new(self, new, *p)) {
            first = p
        }
        let word = |m: &Mirror, c: Id| m.nodes[&m.kid(c)].word.to_string();
        let lo = d.prev(first).map_or(String::new(), |p| word(self, p));
        let (mut all, mut hi, mut at) = (vec![], None, Some(first));
        while let Some(c) = at {
            if !is_new(self, new, c) {
                let w = word(self, c);
                if w > lo {
                    hi = Some(w);
                    break;
                }
            }
            all.push(c);
            at = d.next(c)
        }
        for c in &all {
            new.remove(c);
        }
        if let ([one], Some(k)) = (&all[..], self.nodes.get(&self.kid(n)))
            && k.parent == pk
            && *k.word > *lo
            && hi.as_deref().is_none_or(|h| *k.word < *h)
        {
            return self.look_into(d, *one);
        }
        let words = row(&lo, hi.as_deref(), all.len(), self.salt());
        for (c, w) in all.into_iter().zip(words) {
            self.say_at(d, c, pk, &w)
        }
    }
    fn salt(&mut self) -> u32 {
        if self.by == 0 {
            return 0;
        }
        self.count += 1;
        (self.by ^ self.count.wrapping_mul(0x9E37_79B1)).max(1)
    }
    fn say_at(&mut self, d: &Doc, id: Id, parent: Kid, word: &str) {
        let kid = self.kid(id);
        if kid == 0 {
            return self.say_birth(d, id, parent, word);
        }
        let was_live = self.is_live(kid);
        if !was_live {
            self.raised.insert(kid);
        }
        let at = self.now();
        if let Some(n) = self.nodes.get_mut(&kid) {
            (n.parent, n.word, n.at) = (parent, word.into(), Some(at))
        }
        self.look_into(d, id);
        self.say_place(d, id);
        if was_live {
            self.push(at, Set::At { kid, parent, word: word.into() })
        } else {
            // Who came since it was taken out has never heard of it.
            let mut out = vec![];
            self.tell(d, id, &mut out);
            self.out.extend(out)
        }
    }
    fn say_birth(&mut self, d: &Doc, id: Id, parent: Kid, word: &str) {
        self.count += 1;
        let kid = Kid::from(self.by) << 32 | Kid::from(self.count);
        self.set_kid(id, kid);
        let n = d.node(id);
        let closed = is_closed(d, id);
        let text: Option<Arc<str>> = match n.kind() {
            Kind::Text | Kind::Raw => Some(n.text().into()),
            Kind::Element if closed => Some(d.inner_html(id).into()),
            _ => None,
        };
        if let Some(t) = &text {
            self.values.insert(if closed { Key::Inside(kid) } else { Key::Words(kid) }, t.clone());
        }
        let stamp = self.now();
        self.nodes.insert(kid, Known { id, kind: n.kind(), born: stamp, at: Some(stamp), parent, word: word.into(), tag: n.tag_name(), attrs: n.attrs().into(), closed });
        self.push(stamp, birth(d, id, kid, text));
        if parent != PAGES {
            self.push(stamp, Set::At { kid, parent, word: word.into() })
        }
        self.say_place(d, id);
        if !closed {
            let all: Vec<Id> = d.children(id).collect();
            for (c, w) in all.iter().zip(row("", None, all.len(), 0)) {
                self.say_at(d, *c, kid, &w)
            }
        }
    }
    fn say_gone(&mut self, d: &Doc, all: impl Iterator<Item = Id>) {
        for id in all {
            let kid = self.kid(id);
            let at = self.now();
            // In something nobody knows, or in a text that is on no page, it is as good as gone.
            if d.has(id)
                && d.parent(id).is_none_or(|p| self.nodes.get(&self.kid(p)).is_none_or(|k| k.closed) && d.page_of(p).is_none())
                && let Some(n) = self.nodes.get_mut(&kid).filter(|n| n.parent != 0 && n.parent != PAGES)
            {
                (n.parent, n.at) = (0, Some(at));
                self.push(at, Set::At { kid, parent: 0, word: "".into() })
            }
        }
    }
    /// Compares a node with what is known of it, not what it holds.
    fn look_at(&mut self, d: &Doc, id: Id) {
        let kid = self.kid(id);
        let Some(known) = self.nodes.get(&kid) else { return };
        let n = d.node(id);
        if known.tag != n.tag_name() {
            self.say(Key::Tag(kid), Some(n.tag()))
        }
        let known = &self.nodes[&kid];
        if known.attrs[..] != *n.attrs() {
            let gone: Vec<Name> = known.attrs.iter().map(|a| a.name).filter(|x| n.attr(*x).is_none()).collect();
            for x in gone {
                self.say(Key::Attr(kid, x), None)
            }
            for a in n.attrs() {
                self.say(Key::Attr(kid, a.name), Some(&a.value))
            }
        }
        match n.kind() {
            Kind::Body => {}
            Kind::Text | Kind::Raw => self.say(Key::Words(kid), Some(n.text())),
            Kind::Element => {
                let closed = is_closed(d, id);
                let was = std::mem::replace(&mut self.nodes.get_mut(&kid).expect("it is known").closed, closed);
                if closed {
                    self.forget_inside(d, id);
                    let html = d.inner_html(id);
                    if self.held.get(&kid) == Some(&html) || self.current(&Key::Inside(kid)).as_deref().unwrap_or("") == html {
                        return;
                    }
                    self.held.remove(&kid);
                    return self.say(Key::Inside(kid), Some(&html));
                }
                // Words others wrote there would show once its last layer is gone.
                if (was || d.children(id).next().is_none()) && self.current(&Key::Inside(kid)).is_some_and(|t| !t.is_empty()) {
                    self.say(Key::Inside(kid), Some(""))
                }
                if was {
                    self.held.remove(&kid);
                    self.arrived.extend(d.children(id))
                }
            }
        }
    }
    /// What it holds became words of its text.
    fn forget_inside(&mut self, d: &Doc, id: Id) {
        let mut inside = HashSet::new();
        for c in d.walk(id).skip(1).collect::<Vec<_>>() {
            let k = self.kid(c);
            if k != 0 {
                inside.insert(k);
                self.set_kid(c, 0);
                let at = self.now();
                let Some(n) = self.nodes.get_mut(&k) else { continue };
                n.id = NONE;
                // What it held stays in it.
                if n.parent != 0 && !inside.contains(&n.parent) {
                    (n.parent, n.at) = (0, Some(at));
                    self.push(at, Set::At { kid: k, parent: 0, word: "".into() })
                }
            }
        }
    }
    /// The same, for all it holds too.
    fn look_into(&mut self, d: &Doc, id: Id) {
        self.look_at(d, id);
        let kid = self.kid(id);
        if self.nodes.get(&kid).is_none_or(|n| n.closed) {
            return;
        }
        let mut last = String::new();
        for c in d.children(id) {
            match self.nodes.get(&self.kid(c)) {
                Some(n) if n.parent == kid && *n.word > *last => {
                    last = n.word.to_string();
                    if d.node(c).kind() == Kind::Element && kid_is_page(d, id) {
                        self.say_place(d, c)
                    }
                    self.look_into(d, c)
                }
                _ => self.arrived.push(c),
            }
        }
    }
    fn say_place(&mut self, d: &Doc, id: Id) {
        let kid = self.kid(id);
        if kid != 0 && d.parent(id).is_some_and(|p| kid_is_page(d, p)) && d.node(id).kind() == Kind::Element {
            let (x, y) = d.place(id);
            self.say(Key::Place(kid), Some(&format!("{x} {y}")))
        }
    }
    fn say_texts(&mut self, d: &Doc) {
        for s in d.sheets() {
            self.say_text(Key::Sheet(s.file.as_str().into()), &s.css)
        }
        for (n, t) in d.text_files() {
            // What someone looks at is their own.
            if n != kalka_files::SHOWN_MODES {
                self.say_text(Key::Text(n.into()), t)
            }
        }
    }
    fn say_text(&mut self, key: Key, text: &Arc<str>) {
        match self.values.get(&key) {
            Some(old) if old == text => {}
            Some(_) => self.say(key, Some(text)),
            None => {
                let stamp = self.now();
                self.values.insert(key.clone(), text.clone());
                self.later.insert(key.clone(), Later { whole: Some(stamp), ..Later::default() });
                self.push(stamp, Set::Value { key, part: None, added: false, value: Some(text.clone()) })
            }
        }
    }
    fn say_pages(&mut self, d: &Doc) {
        let mut last = String::new();
        let known: Vec<(Kid, Value)> = d.pages().iter().map(|p| (self.kid(p.body), self.page(self.kid(p.body)))).collect();
        let word = |i: usize| known[i].1["order"].as_str().unwrap_or("").to_string();
        for (i, p) in d.pages().iter().enumerate() {
            let mut order = word(i);
            if order <= last {
                let hi = (i + 1..known.len()).map(word).find(|w| *w > last);
                order = row(&last, hi.as_deref(), 1, self.salt()).remove(0)
            }
            let (was_gone, is_new) = (known[i].1["gone"] == true, known[i].0 == 0);
            if is_new {
                self.say_birth(d, p.body, PAGES, "")
            }
            let kid = self.kid(p.body);
            let said = json!({ "id": p.id, "name": p.name, "file": p.file, "head": p.head, "internal": p.internal, "order": order });
            self.say(Key::Page(kid), Some(&said.to_string()));
            if was_gone {
                self.raised.insert(kid);
                self.look_into(d, p.body);
                let mut out = vec![];
                self.tell(d, p.body, &mut out);
                self.out.extend(out)
            }
            last = order
        }
        let here: HashSet<Id> = d.pages().iter().map(|p| p.body).collect();
        let gone: Vec<Kid> = self.nodes.iter().filter(|(_, n)| n.parent == PAGES && !here.contains(&n.id)).map(|n| *n.0).collect();
        for kid in gone {
            let mut p = self.page(kid);
            if p.is_object() && p["gone"] != true {
                p["gone"] = true.into();
                self.say(Key::Page(kid), Some(&p.to_string()))
            }
        }
    }
    fn page(&self, kid: Kid) -> Value {
        self.values.get(&Key::Page(kid)).and_then(|p| serde_json::from_str(p).ok()).unwrap_or_default()
    }
    /// Pictures and fonts the document has now.
    pub fn add_assets(&mut self, all: impl IntoIterator<Item = (Arc<str>, Arc<[u8]>)>) {
        for (path, bytes) in all {
            if !self.assets.contains_key(&path) {
                let stamp = self.now();
                self.assets.insert(path.clone(), (stamp, Some(bytes.clone())));
                self.push(stamp, Set::Asset { path, bytes: Some(bytes) })
            }
        }
    }
    /// Those the room keeps itself.
    pub fn assets(&self) -> Vec<Arc<str>> {
        self.assets.iter().filter(|a| a.1.1.is_some()).map(|a| a.0.clone()).collect()
    }
    /// The file on the server has these: the room can forget them.
    pub fn in_file(&mut self, has: impl Fn(&str) -> bool) {
        let all: Vec<Arc<str>> = self.assets.iter().filter(|(p, a)| a.1.is_some() && has(p)).map(|a| a.0.clone()).collect();
        for path in all {
            let stamp = self.now();
            self.assets.insert(path.clone(), (stamp, None));
            self.push(stamp, Set::Asset { path, bytes: None })
        }
    }

    // ---- all of it

    /// Everything the room should keep, in place of all that was said.
    pub fn whole(&self, d: &Doc) -> Vec<Change> {
        let mut out = vec![];
        let texts = d.sheets().iter().map(|s| Key::Sheet(s.file.as_str().into())).chain(d.text_files().map(|(n, _)| Key::Text(n.into())));
        for key in texts {
            self.tell_value(&key, &mut out)
        }
        for p in d.pages() {
            self.tell(d, p.body, &mut out)
        }
        for (kid, n) in &self.nodes {
            if n.parent == PAGES && !d.pages().iter().any(|p| p.body == n.id) {
                out.push(Change { stamp: n.born, set: birth(d, n.id, *kid, None) });
                self.tell_value(&Key::Page(*kid), &mut out)
            }
            if let (0, Some(stamp)) = (n.parent, n.at) {
                out.push(Change { stamp, set: Set::At { kid: *kid, parent: 0, word: "".into() } })
            }
        }
        out.extend(self.gone.iter().map(|(kid, stamp)| Change { stamp: *stamp, set: Set::At { kid: *kid, parent: 0, word: "".into() } }));
        out.extend(self.assets.iter().map(|(path, (stamp, bytes))| Change { stamp: *stamp, set: Set::Asset { path: path.clone(), bytes: bytes.clone() } }));
        out
    }
    /// What a copy that has heard this much misses.
    pub fn since(&self, d: &Doc, known: &UpTo) -> Vec<Change> {
        let mut out = self.whole(d);
        for key in self.later.keys().filter(|k| matches!(k, Key::Sheet(_) | Key::Text(_)) && !self.values.contains_key(k)) {
            self.tell_later(key, &mut out)
        }
        // What is on no page too: someone may bring it back, and whoever heard of it before is not told again.
        for (kid, n) in self.nodes.iter().filter(|(k, n)| n.id != NONE && !self.is_live(**k)) {
            self.tell_self(d, *kid, n, &mut out)
        }
        for key in self.later.keys() {
            if let Key::Attr(k, x) = key
                && self.nodes.get(k).is_some_and(|n| n.attrs.iter().all(|a| a.name != *x))
            {
                self.tell_later(key, &mut out)
            }
        }
        out.retain(|c| !known.has(c.stamp));
        out
    }
    /// Pictures and fonts others gave, and those told here.
    pub fn pictures(&self) -> impl Iterator<Item = (&Arc<str>, &Arc<[u8]>)> {
        self.assets.iter().filter_map(|(path, (_, bytes))| Some((path, bytes.as_ref()?)))
    }
    /// A node and all it holds.
    fn tell(&self, d: &Doc, id: Id, out: &mut Vec<Change>) {
        self.tell_one(d, id, out);
        // Attributes that were taken off since.
        for key in self.later.keys() {
            if let Key::Attr(k, x) = key
                && let Some(n) = self.nodes.get(k)
                && n.attrs.iter().all(|a| a.name != *x)
                && d.up(n.id).any(|i| i == id)
            {
                self.tell_later(key, out)
            }
        }
    }
    fn tell_one(&self, d: &Doc, id: Id, out: &mut Vec<Change>) {
        let kid = self.kid(id);
        let Some(n) = self.nodes.get(&kid) else { return };
        self.tell_self(d, kid, n, out);
        if !n.closed {
            for c in d.children(id) {
                self.tell_one(d, c, out)
            }
        }
    }
    fn tell_self(&self, d: &Doc, kid: Kid, n: &Known, out: &mut Vec<Change>) {
        let id = n.id;
        let words = if n.closed { Key::Inside(kid) } else { Key::Words(kid) };
        // As it is now: what was said later says so again.
        let set = Set::Birth { kid, kind: kind_number(d.node(id).kind()), on_lines: d.is_on_lines(id), tag: n.tag, attrs: n.attrs.iter().map(|a| (a.name, a.value.clone())).collect(), text: self.values.get(&words).cloned() };
        out.push(Change { stamp: n.born, set });
        if n.parent != PAGES {
            out.push(Change { stamp: n.at.unwrap_or(n.born), set: Set::At { kid, parent: n.parent, word: n.word.clone() } })
        }
        for a in &n.attrs {
            self.tell_later(&Key::Attr(kid, a.name), out)
        }
        for key in [Key::Tag(kid), Key::Words(kid), Key::Inside(kid)] {
            self.tell_later(&key, out)
        }
        for key in [Key::Place(kid), Key::Page(kid)] {
            self.tell_value(&key, out)
        }
    }
    fn tell_value(&self, key: &Key, out: &mut Vec<Change>) {
        let whole = self.later.get(key).and_then(|l| l.whole);
        if let Some(value) = self.values.get(key) {
            out.push(Change { stamp: whole.unwrap_or_default(), set: Set::Value { key: key.clone(), part: None, added: false, value: Some(value.clone()) } })
        }
        self.tell_parts(key, out)
    }
    fn tell_later(&self, key: &Key, out: &mut Vec<Change>) {
        if let Some(stamp) = self.later.get(key).and_then(|l| l.whole) {
            out.push(Change { stamp, set: Set::Value { key: key.clone(), part: None, added: false, value: self.current(key) } })
        }
        self.tell_parts(key, out)
    }
    fn tell_parts(&self, key: &Key, out: &mut Vec<Change>) {
        for (path, p) in self.later.get(key).into_iter().flat_map(|l| &l.parts) {
            out.push(Change { stamp: p.stamp, set: Set::Value { key: key.clone(), part: Some(path.clone()), added: p.added, value: p.value.as_deref().map(Into::into) } })
        }
    }

    // ---- what others did

    /// Writes what others did in the document. `busy` is the text the person types in: it waits. What the
    /// person did meanwhile is for `changes` to say after.
    pub fn apply(&mut self, d: &mut Doc, all: &[Change], busy: Option<Id>) -> Got {
        // First what this person did: it is not to be taken for what the others say.
        let mine = self.changes(d);
        let mut got = Got::default();
        for c in all.iter().filter(|c| c.stamp.at < LAST) {
            self.clock = self.clock.max(c.stamp.at);
            if let Set::Birth { kid, kind, on_lines, tag, attrs, text } = &c.set {
                self.hear_birth(d, c.stamp, (*kid, *kind, *on_lines, *tag), attrs, text.as_ref())
            }
        }
        d.others(parts::carry, |d| {
            let (mut seen, mut changed, mut emptied) = (HashSet::new(), vec![], vec![]);
            let mut moves: HashMap<Kid, (Stamp, Kid, &str)> = HashMap::new();
            let mut order = vec![];
            for c in all.iter().filter(|c| c.stamp.at < LAST) {
                match &c.set {
                    Set::Birth { .. } => {}
                    // Only where it ends counts.
                    Set::At { kid, parent, word } => match moves.entry(*kid) {
                        Entry::Occupied(mut e) if e.get().0 < c.stamp => {
                            e.insert((c.stamp, *parent, word));
                        }
                        Entry::Occupied(_) => {}
                        Entry::Vacant(e) => {
                            e.insert((c.stamp, *parent, word));
                            order.push(*kid)
                        }
                    },
                    Set::Value { key, part, added, value } => {
                        if self.hear(key, c.stamp, part.as_deref().map(|p| (p, *added)), value.as_deref()) && seen.insert(key) {
                            changed.push(key)
                        }
                    }
                    Set::Asset { path, bytes } => {
                        let old = self.assets.get(path);
                        if is_inside(path) && old.is_none_or(|o| o.0 < c.stamp) {
                            match bytes {
                                Some(b) if old.is_none() => got.assets.push((path.clone(), b.clone())),
                                None if old.is_none() => got.in_file.push(path.clone()),
                                _ => {}
                            }
                            self.assets.insert(path.clone(), (c.stamp, bytes.clone()));
                        }
                    }
                }
            }
            // A layer that goes in one it holds now waits for that one to leave.
            let mut may_blame = false;
            while !order.is_empty() {
                let before = order.len();
                order.retain(|k| {
                    let (stamp, parent, word) = moves[k];
                    let is_done = self.hear_at(d, stamp, (*k, parent, word), may_blame, &mut emptied);
                    may_blame &= !is_done;
                    !is_done
                });
                may_blame = order.len() == before
            }
            let mut pages = false;
            for key in changed {
                match key {
                    Key::Page(_) => pages = true,
                    Key::Inside(k) => emptied.push(*k),
                    _ => self.write(d, key),
                }
            }
            for k in emptied {
                self.write_inside(d, k, busy)
            }
            if pages {
                self.write_pages(d)
            }
        });
        self.cursor = d.cursor();
        // Who came while it was out has never heard of what it holds.
        for k in std::mem::take(&mut self.raised) {
            if let Some(id) = self.id_of(k).filter(|_| self.is_live(k)) {
                let mut out = vec![];
                self.tell(d, id, &mut out);
                self.out.extend(out)
            }
        }
        self.out.splice(0..0, mine);
        got
    }
    /// The person left the text they typed in: what others wrote there shows.
    pub fn let_go(&mut self, d: &mut Doc) {
        if self.held.is_empty() {
            return;
        }
        let mine = self.changes(d);
        let all: Vec<Kid> = std::mem::take(&mut self.held).into_keys().collect();
        d.others(parts::carry, |d| {
            for k in all {
                self.write_inside(d, k, None)
            }
        });
        self.cursor = d.cursor();
        self.out.splice(0..0, mine);
    }
    fn hear_birth(&mut self, d: &mut Doc, stamp: Stamp, (kid, kind, on_lines, tag): (Kid, u8, bool, Name), attrs: &[(Name, Arc<str>)], text: Option<&Arc<str>>) {
        if self.nodes.contains_key(&kid) || kid == 0 || kid == PAGES {
            return;
        }
        let kind = [Kind::Body, Kind::Element, Kind::Text, Kind::Raw][usize::from(kind).min(3)];
        let is_words = matches!(kind, Kind::Text | Kind::Raw);
        let list: Vec<(Name, &str)> = attrs.iter().map(|a| (a.0, &*a.1)).collect();
        let id = d.made(kind, tag, &list, text.map(|t| &**t).filter(|_| is_words), on_lines);
        self.set_kid(id, kid);
        let closed = kind == Kind::Element && text.is_some();
        if let Some(t) = text {
            if closed {
                d.read_inner(t, id)
            }
            self.values.insert(if closed { Key::Inside(kid) } else { Key::Words(kid) }, t.clone());
        }
        let at = self.gone.remove(&kid);
        let parent = if kind == Kind::Body { PAGES } else { 0 };
        self.nodes.insert(kid, Known { id, kind, born: stamp, at, parent, word: "".into(), tag, attrs: d.node(id).attrs().into(), closed });
    }
    /// `false` when it can not be put there yet.
    fn hear_at(&mut self, d: &mut Doc, stamp: Stamp, (kid, parent, word): (Kid, Kid, &str), may_blame: bool, emptied: &mut Vec<Kid>) -> bool {
        let Some(n) = self.nodes.get(&kid) else {
            if parent == 0 {
                let at = self.gone.entry(kid).or_insert(stamp);
                *at = stamp.max(*at)
            }
            return true;
        };
        let (id, old) = (n.id, n.parent);
        // It came before what it is in.
        let waits = n.at == Some(stamp) && parent != 0 && id != NONE && d.parent(id).is_none();
        if n.at.is_some_and(|a| a >= stamp) && !waits || n.parent == PAGES {
            return true;
        }
        if old != 0 && old != parent {
            emptied.push(old)
        }
        // Of something taken out before this copy came, nothing is known.
        let to = self.nodes.get(&parent).filter(|p| !matches!(p.kind, Kind::Text | Kind::Raw)).map(|p| p.id);
        let Some(to) = to.filter(|t| *t != NONE) else {
            if id != NONE {
                d.remove(id)
            }
            let n = self.nodes.get_mut(&kid).expect("it is known");
            (n.parent, n.word, n.at) = (parent, word.into(), Some(stamp));
            return true;
        };
        let id = if id == NONE { self.make_again(d, kid) } else { id };
        if d.page_of(id).is_none() && self.nodes[&kid].at.is_some() {
            self.write_again(d, id)
        }
        // Two people each put one layer in the other. Everyone finds the same one of the two to blame, and
        // puts it on the page.
        if id == to || d.is_inside(to, id) {
            if !may_blame {
                return false;
            }
            let newest = d.up(to).take_while(|i| *i != id).map(|i| self.kid(i)).filter(|k| *k != 0).max_by_key(|k| self.nodes[k].at);
            let Some(page) = d.up(id).last().filter(|b| d.node(*b).kind() == Kind::Body).or(d.pages().first().map(|p| p.body)) else { return true };
            let blamed = newest.filter(|k| self.nodes[k].at > Some(stamp)).unwrap_or(kid);
            let last = d.children_back(page).find_map(|c| self.nodes.get(&self.kid(c))).map_or(String::new(), |n| n.word.to_string());
            let end = row(&last, None, 1, self.salt()).remove(0);
            let (to, now) = (self.kid(page), self.now());
            self.put(d, blamed, to, &end, now);
            self.push(now, Set::At { kid: blamed, parent: to, word: end.into() });
            if blamed == kid {
                return true;
            }
        }
        self.put(d, kid, parent, word, stamp);
        true
    }
    /// A layer that became words here is a layer after all.
    fn make_again(&mut self, d: &mut Doc, kid: Kid) -> Id {
        let n = &self.nodes[&kid];
        let is_words = matches!(n.kind, Kind::Text | Kind::Raw);
        let attrs: Vec<(Name, &str)> = n.attrs.iter().map(|a| (a.name, &*a.value)).collect();
        let text = self.values.get(&if is_words { Key::Words(kid) } else { Key::Inside(kid) });
        let id = d.made(n.kind, n.tag, &attrs, text.map(|t| &**t).filter(|_| is_words), false);
        let mut all: Vec<(Box<str>, Kid)> = self.nodes.iter().filter(|(_, c)| c.parent == kid).map(|(k, c)| (c.word.clone(), *k)).collect();
        all.sort();
        if all.is_empty()
            && let Some(t) = text.filter(|_| !is_words)
        {
            d.read_inner(t, id)
        }
        for (_, k) in all {
            let c = match self.nodes[&k].id {
                NONE => self.make_again(d, k),
                c => c,
            };
            d.insert(c, id, NONE)
        }
        self.set_kid(id, kid);
        let closed = is_closed(d, id);
        let n = self.nodes.get_mut(&kid).expect("it is known");
        (n.id, n.closed) = (id, closed);
        id
    }
    fn put(&mut self, d: &mut Doc, kid: Kid, parent: Kid, word: &str, stamp: Stamp) {
        if self.nodes[&kid].at.is_some() && !self.is_live(kid) {
            self.raised.insert(kid);
        }
        let n = self.nodes.get_mut(&kid).expect("it is known");
        (n.parent, n.word, n.at) = (parent, word.into(), Some(stamp));
        let id = n.id;
        let p = self.nodes.get_mut(&parent).expect("it is known");
        let to = p.id;
        if std::mem::replace(&mut p.closed, false) {
            self.held.remove(&parent);
            for c in d.children(to).collect::<Vec<_>>() {
                d.remove(c)
            }
        }
        let mut before = NONE;
        for c in d.children_back(to).filter(|c| *c != id) {
            let k = self.kid(c);
            match self.nodes.get(&k) {
                Some(n) if (&*n.word, k) <= (word, kid) => break,
                _ => before = c,
            }
        }
        if d.parent(id).is_some() {
            d.move_to(id, to, before);
        } else {
            d.insert(id, to, before)
        }
        if kid_is_page(d, to) {
            self.write(d, &Key::Place(kid))
        }
    }
    /// A node that was out of the pages comes back as everyone knows it: what the undo of this person made
    /// of it there was told to nobody.
    fn write_again(&mut self, d: &mut Doc, id: Id) {
        let mut inside: HashMap<Kid, Vec<(&str, Kid, Id)>> = HashMap::new();
        for (k, n) in self.nodes.iter().filter(|(_, n)| n.id != NONE) {
            inside.entry(n.parent).or_default().push((&n.word, *k, n.id))
        }
        let mut todo = vec![id];
        while let Some(i) = todo.pop() {
            let Some(mut all) = inside.remove(&self.kid(i)) else { continue };
            all.sort();
            let all: Vec<Id> = all.into_iter().map(|c| c.2).filter(|c| *c != i && !d.is_inside(i, *c)).collect();
            if !d.children(i).filter(|c| self.kid(*c) != 0).eq(all.iter().copied()) {
                for c in &all {
                    d.remove(*c);
                    d.insert(*c, i, NONE)
                }
            }
            todo.extend(all)
        }
        for i in d.walk(id).collect::<Vec<_>>() {
            let kid = self.kid(i);
            let Some(n) = self.nodes.get(&kid) else { continue };
            let known = n.attrs.clone();
            d.set_tag(i, n.tag.text());
            for a in d.node(i).attrs().to_vec() {
                if known.iter().all(|k| k.name != a.name) {
                    d.remove_attr(i, a.name)
                }
            }
            for a in &known {
                d.set_attr(i, a.name, &a.value)
            }
            if self.values.contains_key(&Key::Words(kid)) {
                self.write(d, &Key::Words(kid))
            }
            self.write_inside(d, kid, None)
        }
    }
    fn write(&mut self, d: &mut Doc, key: &Key) {
        if let Whose::Node(k) = key.whose()
            && self.id_of(k).is_none()
        {
            return;
        }
        let value = self.current(key);
        let v = value.as_deref();
        match key {
            Key::Attr(k, n) => {
                let id = self.nodes[k].id;
                match v {
                    Some(v) => d.set_attr(id, *n, v),
                    None => d.remove_attr(id, *n),
                }
            }
            Key::Tag(k) => d.set_tag(self.nodes[k].id, v.unwrap_or("div")),
            Key::Words(k) => {
                let id = self.nodes[k].id;
                if matches!(d.node(id).kind(), Kind::Text | Kind::Raw) {
                    d.set_text(id, v.unwrap_or(""))
                }
            }
            Key::Place(k) => {
                let at = v.and_then(|v| v.split_once(' ')).and_then(|(x, y)| Some((x.parse::<f32>().ok()?, y.parse::<f32>().ok()?)));
                if let Some((x, y)) = at.filter(|(x, y)| x.is_finite() && y.is_finite()) {
                    d.set_place(self.nodes[k].id, x, y)
                }
            }
            Key::Sheet(f) if is_inside(f) && f.ends_with(".css") => d.set_sheet(f, v.unwrap_or("")),
            Key::Text(n) => d.set_text_file(n, v.unwrap_or("")),
            Key::Sheet(_) | Key::Inside(_) | Key::Page(_) => {}
        }
    }
    /// The words of a text, or the drawing: they show when no layer is in it.
    fn write_inside(&mut self, d: &mut Doc, kid: Kid, busy: Option<Id>) {
        let Some(id) = self.id_of(kid) else { return };
        if d.node(id).kind() != Kind::Element || d.children(id).any(|c| self.nodes.get(&self.kid(c)).is_some_and(|n| n.parent == kid)) {
            return;
        }
        // An undo put a layer back in the text while it was on no page.
        self.forget_inside(d, id);
        let html = self.current(&Key::Inside(kid)).unwrap_or_default();
        let is = d.inner_html(id);
        if *is == *html {
            return;
        }
        if busy.is_some_and(|b| b == id || d.is_inside(b, id)) {
            self.held.insert(kid, is);
            return;
        }
        let new = d.made(Kind::Element, d.node(id).tag_name(), &[], None, false);
        d.read_inner(&html, new);
        let (old, mut new): (Vec<Id>, Vec<Id>) = (d.children(id).collect(), d.children(new).collect());
        // The same words node, so that the undo of who wrote it still has it.
        if let ([a], [b]) = (&old[..], &new[..])
            && [a, b].iter().all(|i| d.node(**i).kind() == Kind::Text)
        {
            let words = d.node(*b).text().to_string();
            d.set_text(*a, &words);
            new.clear()
        } else {
            old.into_iter().for_each(|c| d.remove(c))
        }
        for c in new {
            d.remove(c);
            d.insert(c, id, NONE)
        }
        self.nodes.get_mut(&kid).expect("it is known").closed = true
    }
    fn write_pages(&mut self, d: &mut Doc) {
        let mut all: Vec<(String, Kid, Page)> = vec![];
        for (kid, n) in self.nodes.iter().filter(|n| n.1.parent == PAGES) {
            let v = self.page(*kid);
            let word = |k: &str| v[k].as_str().unwrap_or("").to_string();
            if v.is_object() && v["gone"] != true {
                all.push((word("order"), *kid, Page { id: word("id"), name: word("name"), file: word("file"), body: n.id, head: word("head"), internal: v["internal"] == true }))
            }
        }
        all.sort_by(|a, b| (&a.0, a.1).cmp(&(&b.0, b.1)));
        let mut files = HashSet::new();
        for (_, kid, p) in &mut all {
            // Two people who each add a page give it the same file.
            if !is_inside(&p.file) || !p.file.ends_with(".html") || files.contains(&p.file) {
                p.file = format!("pages/page-{kid:x}.html");
                let mut said = self.page(*kid);
                said["file"] = p.file.as_str().into();
                self.say(Key::Page(*kid), Some(&said.to_string()))
            }
            files.insert(p.file.clone());
        }
        // A document always has a page.
        if !all.is_empty() {
            d.set_pages("", all.into_iter().map(|p| p.2).collect())
        }
    }
}

fn cut_of_key(key: &Key) -> Cut {
    match key {
        Key::Attr(_, n) => cut_of(Said::Attr(*n)),
        Key::Sheet(_) => Cut::Css,
        Key::Text(_) | Key::Page(_) => Cut::Json,
        Key::Tag(_) | Key::Words(_) | Key::Inside(_) | Key::Place(_) => Cut::Whole,
    }
}
fn kid_is_page(d: &Doc, id: Id) -> bool {
    d.node(id).kind() == Kind::Body
}
fn kind_number(k: Kind) -> u8 {
    match k {
        Kind::Body => 0,
        Kind::Element => 1,
        Kind::Text => 2,
        Kind::Raw => 3,
    }
}
fn birth(d: &Doc, id: Id, kid: Kid, text: Option<Arc<str>>) -> Set {
    let n = d.node(id);
    Set::Birth { kid, kind: kind_number(n.kind()), on_lines: d.is_on_lines(id), tag: n.tag_name(), attrs: n.attrs().iter().map(|a| (a.name, a.value.clone())).collect(), text }
}
/// A text, or a drawing without layers: two people do not work inside one at the same time.
fn is_closed(d: &Doc, id: Id) -> bool {
    let n = d.node(id);
    n.kind() == Kind::Element && (d.is_text_layer(id) || n.tag_name() == name::SVG && !d.walk(id).skip(1).any(|i| d.is_layer(i)))
}
/// A path that stays in the document's folder.
fn is_inside(path: &str) -> bool {
    !path.contains(['\\', ':', '\0']) && path.split('/').all(|p| !p.is_empty() && p != "." && p != "..")
}
