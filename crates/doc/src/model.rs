// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use crate::name::{self, Name};
use crate::style::decls;
use foldhash::fast::RandomState as Quick;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

/// A node of the document. Never used twice in a document's life.
pub type Id = u32;
/// No node.
pub const NONE: Id = u32::MAX;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    /// The `<body>` of a page.
    Body,
    Element,
    /// A run of text in an element.
    Text,
    /// Markup kept as written and never shown: scripts, comments, `<style>`.
    Raw,
}

#[derive(Clone, PartialEq, Debug)]
pub struct Attr {
    pub name: Name,
    pub value: Arc<str>,
}

#[derive(Clone, Debug)]
pub struct Node {
    pub(crate) attrs: Box<[Attr]>,
    /// The words of a `Text`, the markup of a `Raw`.
    pub(crate) text: Option<Arc<str>>,
    pub(crate) parent: Id,
    pub(crate) first: Id,
    pub(crate) last: Id,
    pub(crate) prev: Id,
    pub(crate) next: Id,
    pub(crate) tag: Name,
    /// Goes up each time this node or anything in it changes.
    pub(crate) rev: u32,
    pub(crate) kind: Kind,
    /// Its children each had a line of their own in the file.
    pub(crate) on_lines: bool,
}

impl Node {
    pub(crate) fn new(kind: Kind, tag: Name) -> Node {
        Node { attrs: Box::new([]), text: None, parent: NONE, first: NONE, last: NONE, prev: NONE, next: NONE, tag, rev: 0, kind, on_lines: false }
    }
    pub fn kind(&self) -> Kind {
        self.kind
    }
    pub fn tag(&self) -> &'static str {
        self.tag.text()
    }
    pub fn tag_name(&self) -> Name {
        self.tag
    }
    pub fn parent(&self) -> Id {
        self.parent
    }
    pub fn attrs(&self) -> &[Attr] {
        &self.attrs
    }
    pub fn text(&self) -> &str {
        self.text.as_deref().unwrap_or("")
    }
    pub fn rev(&self) -> u32 {
        self.rev
    }
    pub fn attr(&self, name: Name) -> Option<&str> {
        self.attrs.iter().find(|a| a.name == name).map(|a| &*a.value)
    }
}

#[derive(Clone, PartialEq, Debug)]
pub struct Page {
    pub id: String,
    pub name: String,
    /// Its file in the folder, such as `pages/home.html`.
    pub file: String,
    /// Its `Body`. The body's elements are the artboards.
    pub body: Id,
    /// What the file's `<head>` holds beyond what Kalka writes, kept as written.
    pub head: String,
    pub internal: bool,
}

/// A stylesheet of the document, as written.
#[derive(Clone, PartialEq, Debug)]
pub struct Sheet {
    /// Its file in the folder, such as `styles.css`.
    pub file: String,
    pub css: Arc<str>,
}

#[derive(Default)]
pub struct Doc {
    pub(crate) nodes: Vec<Node>,
    /// Places in `nodes` to use again.
    pub(crate) free: Vec<Id>,
    pub(crate) pages: Vec<Page>,
    /// In the order pages read them: the variables first, then the classes.
    pub(crate) sheets: Vec<Sheet>,
    pub name: String,
    /// What the sheets say, read when it is asked for.
    pub(crate) rules: std::sync::OnceLock<crate::look::Rules>,
    /// Where artboards are on the canvas. HTML has no place for it.
    pub(crate) places: HashMap<Id, (f32, f32)>,
    pub(crate) by_id: HashMap<Arc<str>, Id, Quick>,
    pub(crate) next_serial: u64,
    pub(crate) rev: u64,
    /// Texts of the document that are neither pages nor stylesheets, by their names.
    pub(crate) text_files: std::collections::BTreeMap<String, Arc<str>>,
    /// What pages are drawn with in place of `sheets`, and how it is made.
    pub(crate) shown: std::sync::OnceLock<Vec<Sheet>>,
    pub(crate) dress: Option<fn(&Doc) -> Vec<Sheet>>,
    /// What a page brought from a site comes to, by layer: its own sheets say more than this document can read.
    pub(crate) drawn: std::sync::Arc<HashMap<Id, Vec<(&'static str, Arc<str>)>>>,
    /// What it says of these comes before the sheets.
    pub(crate) drawn_first: &'static [&'static str],
    pub(crate) follower: Option<Box<dyn crate::follow::Follower>>,
    /// The one that only sees whole steps.
    pub(crate) last: Option<Box<dyn crate::follow::Follower>>,
    pub(crate) history: crate::edit::History,
    /// Every different attribute value while a file is read, so that equal ones are kept once.
    pub(crate) shared: HashSet<Arc<str>, Quick>,
}

/// How the rules an agent writes for one layer begin.
const SCOPE_OF: &str = "@scope ([data-kalka-id=\"";

impl Doc {
    /// An empty document, without a page.
    pub fn new() -> Doc {
        Doc { name: "Untitled".into(), next_serial: 10, ..Doc::default() }
    }

    /// The same document apart, its layers under the same ids, to be changed without this one: a prototype
    /// plays on it. It has no past, and nothing follows its changes yet.
    pub fn apart(&self) -> Doc {
        let mut d = Doc {
            nodes: self.nodes.clone(),
            pages: self.pages.clone(),
            sheets: self.sheets.clone(),
            name: self.name.clone(),
            places: self.places.clone(),
            by_id: self.by_id.clone(),
            next_serial: self.next_serial,
            rev: self.rev,
            text_files: self.text_files.clone(),
            dress: self.dress,
            drawn: self.drawn.clone(),
            drawn_first: self.drawn_first,
            ..Doc::default()
        };
        d.start_history();
        d
    }

    pub fn node(&self, id: Id) -> &Node {
        &self.nodes[id as usize]
    }
    pub fn has(&self, id: Id) -> bool {
        (id as usize) < self.nodes.len()
    }
    /// Goes up with every change.
    pub fn rev(&self) -> u64 {
        self.rev
    }
    /// How many nodes were ever made.
    pub fn len(&self) -> usize {
        self.nodes.len()
    }
    pub fn is_empty(&self) -> bool {
        self.nodes.is_empty()
    }
    pub fn pages(&self) -> &[Page] {
        &self.pages
    }
    pub fn sheets(&self) -> &[Sheet] {
        &self.sheets
    }
    /// The sheets the canvas draws with: those of the document, but for what the person chose to look at,
    /// such as another mode of the variables. Files never have them.
    pub fn shown_sheets(&self) -> &[Sheet] {
        self.shown.get_or_init(|| self.dress.map_or_else(|| self.sheets.clone(), |f| f(self)))
    }
    /// How `shown_sheets` is made. It is asked again when a sheet or a text file changes.
    pub fn set_dress(&mut self, f: fn(&Doc) -> Vec<Sheet>) {
        self.dress = Some(f);
        self.sheets_changed()
    }
    /// What each layer looks like where neither it nor the sheets of the document say, as the engine draws it.
    /// Only for reading: it is in no file, and layers made later have none.
    /// For the properties of `first` it comes before the sheets, and what it leaves out nobody says: a page seen
    /// in a narrow window follows rules that are not read here.
    pub fn set_drawn(&mut self, drawn: HashMap<Id, Vec<(&'static str, Arc<str>)>>, first: &'static [&'static str]) {
        (self.drawn, self.drawn_first) = (drawn.into(), first);
        self.rev += 1
    }
    pub(crate) fn sheets_changed(&mut self) {
        self.shown.take();
        self.rules.take();
    }
    /// A text kept beside the pages, `""` when there is none: the variables' files are some.
    pub fn text_file(&self, name: &str) -> Arc<str> {
        self.text_files.get(name).cloned().unwrap_or_default()
    }
    pub fn text_files(&self) -> impl Iterator<Item = (&str, &Arc<str>)> {
        self.text_files.iter().map(|(n, t)| (n.as_str(), t))
    }

    // ---- the tree

    pub fn children(&self, id: Id) -> impl Iterator<Item = Id> + '_ {
        std::iter::successors(some(self.nodes[id as usize].first), |i| some(self.nodes[*i as usize].next))
    }
    /// Last first.
    pub fn children_back(&self, id: Id) -> impl Iterator<Item = Id> + '_ {
        std::iter::successors(some(self.nodes[id as usize].last), |i| some(self.nodes[*i as usize].prev))
    }
    /// The layers right inside one.
    pub fn layers(&self, id: Id) -> impl Iterator<Item = Id> + '_ {
        self.children(id).filter(|i| self.is_layer(*i))
    }
    pub fn next(&self, id: Id) -> Option<Id> {
        some(self.nodes[id as usize].next)
    }
    pub fn prev(&self, id: Id) -> Option<Id> {
        some(self.nodes[id as usize].prev)
    }
    pub fn parent(&self, id: Id) -> Option<Id> {
        some(self.nodes[id as usize].parent)
    }
    /// The node, then what holds it, up to the page's body.
    pub fn up(&self, id: Id) -> impl Iterator<Item = Id> + '_ {
        std::iter::successors(some(id), |i| self.parent(*i))
    }
    /// The node and all it holds, each before what it holds.
    pub fn walk(&self, id: Id) -> impl Iterator<Item = Id> + '_ {
        let mut at = some(id);
        std::iter::from_fn(move || {
            let now = at?;
            let n = &self.nodes[now as usize];
            at = some(n.first).or_else(|| {
                let mut i = now;
                while i != id {
                    if let Some(next) = some(self.nodes[i as usize].next) {
                        return Some(next);
                    }
                    i = self.nodes[i as usize].parent
                }
                None
            });
            Some(now)
        })
    }
    /// These nodes of `root` in the order of the document. It goes only where they are: a gesture asks for it at
    /// each frame.
    pub fn in_order(&self, root: Id, ids: &[Id]) -> Vec<Id> {
        let asked: HashSet<Id> = ids.iter().copied().collect();
        let mut above = HashSet::new();
        for id in &asked {
            for i in self.up(*id).skip(1) {
                if !above.insert(i) {
                    break;
                }
            }
        }
        let mut out = Vec::with_capacity(asked.len());
        let mut left = vec![root];
        while let Some(i) = left.pop() {
            if asked.contains(&i) {
                out.push(i)
            }
            if above.contains(&i) {
                let from = left.len();
                left.extend(self.children(i));
                left[from..].reverse()
            }
        }
        out
    }
    /// The page a node is on; `None` for one taken out.
    pub fn page_of(&self, id: Id) -> Option<usize> {
        let top = self.up(id).last()?;
        self.pages.iter().position(|p| p.body == top)
    }
    pub fn is_artboard(&self, id: Id) -> bool {
        self.parent(id).is_some_and(|p| self.nodes[p as usize].kind == Kind::Body) && self.is_layer(id)
    }
    /// The artboard that holds a node, itself included.
    pub fn artboard_of(&self, id: Id) -> Option<Id> {
        self.up(id).find(|i| self.is_artboard(*i))
    }
    pub fn is_inside(&self, id: Id, above: Id) -> bool {
        self.up(id).skip(1).any(|i| i == above)
    }
    /// Where an artboard is on the canvas.
    pub fn place(&self, id: Id) -> (f32, f32) {
        self.places.get(&id).copied().unwrap_or_default()
    }

    // ---- what a node says

    pub fn attr(&self, id: Id, name: Name) -> &str {
        self.nodes[id as usize].attr(name).unwrap_or("")
    }
    pub fn has_attr(&self, id: Id, name: Name) -> bool {
        self.nodes[id as usize].attr(name).is_some()
    }
    /// A declaration of the node's own style, `""` when there is none.
    pub fn style(&self, id: Id, name: &str) -> &str {
        decls(self.attr(id, name::STYLE)).filter(|d| d.0 == name).last().map_or("", |d| d.1)
    }
    /// An element a person sees as one thing: a drawing is a layer, its paths are not.
    pub fn is_layer(&self, id: Id) -> bool {
        let n = &self.nodes[id as usize];
        n.kind == Kind::Element && !n.tag.is_ink()
    }
    /// Whether a layer is drawn from the layers in it: a union, a subtraction, an intersection, an exclusion.
    /// It is one `<svg>`: its drawing, then those layers, its sources.
    pub fn is_joined(&self, id: Id) -> bool {
        self.nodes[id as usize].tag == name::SVG && self.attr(id, name::KALKA_TYPE) == "boolean-operation"
    }
    /// Whether it is one of the layers a joined shape is made of. Nothing paints them.
    pub fn is_source(&self, id: Id) -> bool {
        self.is_layer(id) && self.parent(id).is_some_and(|p| self.is_joined(p))
    }
    /// An element that holds words and no other layer. An empty `<p>` is one too, unless it says it is a frame. Those that only change how a part of a sentence
    /// looks are of the sentence.
    pub fn is_text_layer(&self, id: Id) -> bool {
        let n = &self.nodes[id as usize];
        if n.kind != Kind::Element {
            return false;
        }
        if n.tag == name::SVG {
            return self.text_path(id).is_some();
        }
        let (mut words, mut said, mut parts) = (false, false, false);
        let is_text = self.attr(id, name::KALKA_TYPE) == "text";
        for c in self.children(id) {
            let k = &self.nodes[c as usize];
            match k.kind {
                Kind::Element if k.tag == name::BR => {}
                Kind::Element if self.is_part_of_words(c) || is_text && self.is_row_of_words(c, 0) => parts = true,
                Kind::Element => return false,
                Kind::Text => (words, said) = (true, said || !k.text().trim().is_empty()),
                _ => {}
            }
        }
        let is_sentence = matches!(n.tag(), "p" | "span" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6") || is_text;
        if parts { said || is_sentence } else { words || (n.tag == name::SPAN || n.tag == name::P) && self.attr(id, name::KALKA_TYPE) != "frame" }
    }
    /// The `<textPath>` that holds the words of a text on a path: that text is an `<svg>`.
    pub fn text_path(&self, id: Id) -> Option<Id> {
        let kid = |id: Id, tag: Name| self.children(id).find(|c| self.nodes[*c as usize].tag == tag);
        let is_one = self.nodes[id as usize].tag == name::SVG && self.attr(id, name::KALKA_TYPE) == "text";
        kid(kid(id, name::TEXT).filter(|_| is_one)?, name::TEXT_PATH)
    }
    fn is_part_of_words(&self, id: Id) -> bool {
        let is_inline = matches!(self.nodes[id as usize].tag(), "a" | "abbr" | "b" | "cite" | "code" | "em" | "i" | "kbd" | "mark" | "q" | "s" | "small" | "span" | "strong" | "sub" | "sup" | "time" | "u");
        let mut words = false;
        is_inline
            && self.style(id, "position").is_empty()
            && self.style(id, "display").is_empty()
            && self.children(id).all(|c| {
                let k = &self.nodes[c as usize];
                words |= k.kind != Kind::Raw && k.tag != name::BR;
                k.kind != Kind::Element || k.tag == name::BR || self.is_part_of_words(c)
            })
            && words
    }
    /// A paragraph or a list of a text: words, then the lists deeper in an item.
    fn is_row_of_words(&self, id: Id, deep: usize) -> bool {
        let mut below = false;
        let is_word = |c: Id| {
            let k = &self.nodes[c as usize];
            let is_list = matches!(k.tag(), "ul" | "ol");
            below |= is_list;
            if is_list { deep > 0 && self.is_row_of_words(c, deep) } else { !below && (k.kind != Kind::Element || k.tag == name::BR || self.is_part_of_words(c)) || k.kind == Kind::Text && k.text().trim().is_empty() }
        };
        match self.nodes[id as usize].tag() {
            "p" => deep == 0 && self.children(id).all(is_word),
            "li" => self.children(id).all(is_word),
            "ul" | "ol" if deep < 9 => self.children(id).all(|c| {
                let k = &self.nodes[c as usize];
                if k.kind == Kind::Text { k.text().trim().is_empty() } else { k.tag() == "li" && self.is_row_of_words(c, deep + 1) }
            }),
            _ => false,
        }
    }
    /// The words in a node, those of what it holds included. The paragraphs of a text are lines.
    pub fn text_of(&self, id: Id) -> String {
        let mut out = String::new();
        for i in self.walk(id) {
            let n = &self.nodes[i as usize];
            if n.kind == Kind::Text {
                out.push_str(n.text())
            } else if i != id && !out.is_empty() && matches!(n.tag(), "p" | "li") && !out.ends_with('\n') && self.attr(id, name::KALKA_TYPE) == "text" {
                out.push('\n')
            }
        }
        out
    }
    /// The name the layers' list shows: its own, else its words, its id, its class or its tag.
    pub fn layer_name(&self, id: Id) -> String {
        let given = self.attr(id, name::KALKA_NAME);
        if !given.is_empty() {
            return given.into();
        }
        if self.is_text_layer(id) {
            let t = self.text_of(id);
            if !t.trim().is_empty() {
                return t.split_whitespace().take(12).collect::<Vec<_>>().join(" ");
            }
        }
        for n in [name::ID, name::CLASS] {
            if let Some(w) = self.attr(id, n).split_whitespace().next() {
                return w.into();
            }
        }
        self.nodes[id as usize].tag().into()
    }
    /// What the rules written in a layer, `@scope ([data-kalka-id="…"])`, call that layer: its id, or that of the one it
    /// was copied from when they are still the words of that one, as in an instance.
    pub fn scope_mark(&self, id: Id) -> Option<&str> {
        let css = self.children(id).map(|c| self.node(c)).find(|n| n.kind() == Kind::Raw && n.text().starts_with("<style") && n.text().contains(SCOPE_OF))?.text();
        css[css.find(SCOPE_OF)? + SCOPE_OF.len()..].split('"').next().filter(|m| !m.is_empty())
    }
    /// The layer with this `data-kalka-id`.
    pub fn by_kalka_id(&self, id: &str) -> Option<Id> {
        self.by_id.get(id).copied().filter(|i| self.attr(*i, name::KALKA_ID) == id && self.page_of(*i).is_some())
    }

    // ---- making nodes, without a trace: `edit.rs` records what is put in the page

    pub(crate) fn push_node(&mut self, n: Node) -> Id {
        if let Some(i) = self.free.pop() {
            self.nodes[i as usize] = n;
            return i;
        }
        self.nodes.push(n);
        self.nodes.len() as Id - 1
    }
    /// One copy of each value.
    pub(crate) fn share(&mut self, s: &str) -> Arc<str> {
        if let Some(a) = self.shared.get(s) {
            return a.clone();
        }
        let a: Arc<str> = s.into();
        self.shared.insert(a.clone());
        a
    }
    pub(crate) fn know(&mut self, id: Id) {
        if let Some(a) = self.nodes[id as usize].attrs.iter().find(|a| a.name == name::KALKA_ID) {
            self.by_id.insert(a.value.clone(), id);
        }
    }
    /// An id for `data-kalka-id` nothing has.
    pub fn fresh_id(&mut self) -> String {
        self.fresh().to_string()
    }
    /// The same, to put on a node as it is: a large design asks for thousands.
    pub(crate) fn fresh(&mut self) -> Arc<str> {
        loop {
            self.next_serial += 1;
            let (mut b, mut at, mut n) = ([0; 24], 24, self.next_serial);
            while n > 0 {
                at -= 1;
                b[at] = b'0' + (n % 10) as u8;
                n /= 10
            }
            at -= 2;
            b[at..at + 2].copy_from_slice(b"k:");
            let s = std::str::from_utf8(&b[at..]).expect("digits are text");
            if !self.by_id.contains_key(s) {
                return s.into();
            }
        }
    }
    /// Puts a node between two others, `before` at the end with `NONE`.
    pub(crate) fn link(&mut self, id: Id, parent: Id, before: Id) {
        let prev = if before == NONE { self.nodes[parent as usize].last } else { self.nodes[before as usize].prev };
        let n = &mut self.nodes[id as usize];
        (n.parent, n.prev, n.next) = (parent, prev, before);
        if prev == NONE { self.nodes[parent as usize].first = id } else { self.nodes[prev as usize].next = id }
        if before == NONE { self.nodes[parent as usize].last = id } else { self.nodes[before as usize].prev = id }
    }
    pub(crate) fn unlink(&mut self, id: Id) {
        let (parent, prev, next) = (self.nodes[id as usize].parent, self.nodes[id as usize].prev, self.nodes[id as usize].next);
        if prev == NONE { self.nodes[parent as usize].first = next } else { self.nodes[prev as usize].next = next }
        if next == NONE { self.nodes[parent as usize].last = prev } else { self.nodes[next as usize].prev = prev }
        let n = &mut self.nodes[id as usize];
        (n.parent, n.prev, n.next) = (NONE, NONE, NONE)
    }
}

pub(crate) fn some(id: Id) -> Option<Id> {
    (id != NONE).then_some(id)
}
