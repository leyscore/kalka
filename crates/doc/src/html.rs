// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Reads and writes the HTML of a Kalka folder: one element a line, two spaces a level, a text layer on
//! one line. It is a reader for documents, not for the open web: it knows void elements, quotes,
//! entities and comments, closes what a wrong end tag leaves open, and keeps every attribute. The
//! engine has the whole HTML parser.
use crate::model::{Attr, Doc, Id, Kind, NONE, Node};
use crate::name::{self, Name};
use crate::style::decls;
use memchr::{memchr, memchr3};
use std::collections::HashMap;

/// What a page's file says besides its layers.
#[derive(Default, Debug, PartialEq)]
pub struct ReadPage {
    pub title: String,
    /// What `<head>` holds beyond the title, the charset and Kalka's own stylesheets.
    pub head: String,
    /// From `data-kalka-page`.
    pub id: String,
}

/// What follows the last layer in a page's file.
pub const PAGE_END: &str = "</body>\n</html>\n";

/// On the `<template>` that holds the layers of the joined shape before it: which one that is.
const CHILDREN_OF: &str = "data-kalka-children-of";

pub(crate) fn is_space(c: u8) -> bool {
    matches!(c, b' ' | b'\n' | b'\t' | b'\r' | 0x0c)
}
pub(crate) fn starts_tag(c: Option<&u8>) -> bool {
    c.is_some_and(|c| c.is_ascii_alphabetic() || matches!(c, b'/' | b'!' | b'?'))
}
/// Markup kept as written, never a layer.
pub(crate) fn is_kept(tag: &str) -> bool {
    matches!(tag, "script" | "style" | "link" | "meta" | "noscript" | "base" | "template")
}
pub fn is_void(tag: &str) -> bool {
    matches!(tag, "img" | "br" | "hr" | "input" | "link" | "meta" | "base" | "source" | "track" | "wbr" | "col" | "area" | "embed")
}
pub(crate) fn from(s: &str, what: &str, at: usize) -> Option<usize> {
    s.get(at..)?.find(what).map(|i| i + at)
}
/// The `>` that ends the tag opened at `at`, quotes respected.
pub(crate) fn tag_end(s: &str, at: usize) -> usize {
    let (b, mut i) = (s.as_bytes(), at);
    while let Some(n) = b.get(i..).and_then(|b| memchr3(b'>', b'"', b'\'', b)) {
        i += n;
        if b[i] == b'>' {
            return i;
        }
        let Some(n) = memchr(b[i], &b[i + 1..]) else { break };
        i += n + 2
    }
    s.len()
}

impl Doc {
    /// A page's file, read into a new body.
    pub fn read_page(&mut self, html: &str) -> (Id, ReadPage) {
        let body = self.push_node(Node::new(Kind::Body, name::BODY));
        let mut out = ReadPage::default();
        let mut start = 0;
        if let Some(at) = html.find("<body") {
            let end = tag_end(html, at);
            let attrs = self.read_attrs(&html[at + 5..end], &mut vec![]);
            out.id = attrs.iter().find(|a| a.name == name::KALKA_PAGE).map(|a| a.value.to_string()).unwrap_or_default();
            self.nodes[body as usize].attrs = attrs;
            // A page can have been given an id as a layer has: no layer gets the same.
            self.know(body);
            start = (end + 1).min(html.len());
            (out.head, out.title) = kept_head(&html[..at])
        }
        let end = html.rfind("</body").filter(|e| *e >= start).unwrap_or(html.len());
        self.read_nodes(&html[start..end], body);
        (body, out)
    }

    /// Reads layers that are nowhere yet: `insert` puts them in a page. One whose id is free keeps it, so
    /// what was cut comes back as itself; the others get new ones.
    pub fn read_layers(&mut self, html: &str) -> Vec<Id> {
        let known = std::mem::take(&mut self.by_id);
        let (shelf, _) = self.read_page(html);
        self.by_id = known;
        let all: Vec<Id> = self.walk(shelf).collect();
        let (mut ids, mut any) = (HashMap::new(), false);
        for id in all {
            let own = self.attr(id, name::KALKA_ID).to_string();
            if !self.is_layer(id) {
                continue;
            }
            if own.is_empty() || self.by_kalka_id(&own).is_some() {
                let new = self.fresh_id();
                if !own.is_empty() {
                    any = true;
                    ids.insert(format!("\"{own}\""), format!("\"{new}\""));
                }
                let value = self.share(&new);
                let n = &mut self.nodes[id as usize];
                match n.attrs.iter_mut().find(|a| a.name == name::KALKA_ID) {
                    Some(a) => a.value = value,
                    None => n.attrs = n.attrs.iter().cloned().chain([Attr { name: name::KALKA_ID, value }]).collect(),
                }
            } else {
                ids.insert(format!("\"{own}\""), format!("\"{own}\""));
            }
            self.know(id)
        }
        if any {
            self.rename_in_props(shelf, &ids)
        }
        let out: Vec<Id> = self.layers(shelf).collect();
        for id in &out {
            self.unlink(*id)
        }
        out
    }

    /// Reads HTML at the end of a node's children, without a step: on a node that is in a page, use it
    /// on a new one, then `insert` what it holds.
    pub fn read_nodes(&mut self, html: &str, parent: Id) {
        let keeps = self.keeps_space(parent, false);
        self.read_nodes_as(html, parent, keeps, false)
    }
    /// `exactly`, every blank is content: HTML that `inner_html` wrote.
    pub(crate) fn read_nodes_as(&mut self, html: &str, parent: Id, keeps: bool, exactly: bool) {
        let b = html.as_bytes();
        // The nearest `white-space` decides whether blanks are content.
        let mut open = vec![(parent, keeps || exactly, name::NOTHING)];
        let (mut i, mut room) = (0, vec![]);
        while i < b.len() {
            let (top, keeps, _) = *open.last().expect("the parent stays open");
            if b[i] != b'<' || !starts_tag(b.get(i + 1)) {
                let mut end = i + 1;
                while end < b.len() && !(b[end] == b'<' && starts_tag(b.get(end + 1))) {
                    end += 1
                }
                let raw = &html[i..end];
                let blank = raw.bytes().all(is_space);
                let t = &self.nodes[top as usize];
                // Blanks between layers are only how the file is laid out.
                if exactly || !blank || keeps && t.tag != name::DIV || !raw.contains('\n') && t.first != NONE {
                    let words = if keeps { decode(raw) } else { decode(&collapse(raw)) };
                    let n = self.create_text(&words);
                    self.link(n, top, NONE)
                } else if t.first == NONE {
                    self.nodes[top as usize].on_lines = true
                }
                i = end;
                continue;
            }
            if html[i..].starts_with("<!--") {
                let stop = from(html, "-->", i).map_or(b.len(), |e| e + 3);
                self.keep_raw(&html[i..stop], top);
                i = stop;
                continue;
            }
            let end = tag_end(html, i);
            let next = (end + 1).min(b.len());
            match b[i + 1] {
                b'!' | b'?' => {}
                b'/' => {
                    let tag = Name::of_tag(html[i + 2..end].trim());
                    if let Some(k) = open.iter().skip(1).rposition(|o| o.2 == tag) {
                        open.truncate(k + 1)
                    }
                }
                _ => {
                    let name_end = (i + 1..end).find(|k| is_space(b[*k]) || b[*k] == b'/').unwrap_or(end);
                    let tag_name = Name::of_tag(&html[i + 1..name_end]);
                    let tag = tag_name.text();
                    if tag == "template"
                        && let Some(id) = self.sources_of(&html[name_end..end], top)
                    {
                        open.push((id, false, name::TEMPLATE));
                        i = next;
                        continue;
                    }
                    if is_kept(tag) {
                        let stop = if is_void(tag) { next } else { from(html, &format!("</{tag}"), next).map_or(b.len(), |c| (tag_end(html, c) + 1).min(b.len())) };
                        self.keep_raw(&html[i..stop], top);
                        i = stop;
                        continue;
                    }
                    let closed = b[end - 1] == b'/';
                    let attrs = self.read_attrs(&html[name_end..(if closed { end - 1 } else { end }).max(name_end)], &mut room);
                    let mut n = Node::new(Kind::Element, tag_name);
                    n.attrs = attrs;
                    let id = self.push_node(n);
                    self.know(id);
                    self.link(id, top, NONE);
                    if !closed && !is_void(tag) {
                        let keeps = exactly || self.keeps_space(id, keeps);
                        open.push((id, keeps, tag_name))
                    }
                }
            }
            i = next
        }
    }

    /// Reads HTML that comes from outside this document into a new node that is nowhere, and gives every
    /// layer an id. An id the document has already is given again, unless its layer is `inside` this one:
    /// what is read is then a new version of it. `keep` sees each element first, and may change what it
    /// says or refuse it with all it holds.
    pub fn read_loose(&mut self, html: &str, inside: Option<Id>, keep: &mut dyn FnMut(&str, &mut Vec<Attr>) -> bool) -> Id {
        // The ids read must not take the place of the document's own.
        let known = std::mem::take(&mut self.by_id);
        let holder = self.push_node(Node::new(Kind::Element, name::DIV));
        self.read_nodes(html, holder);
        self.by_id = known;
        let mut taken = std::collections::HashSet::new();
        let mut at = self.nodes[holder as usize].first;
        while at != NONE {
            let n = &mut self.nodes[at as usize];
            let mut inner = n.first;
            if n.kind == Kind::Element {
                let mut attrs = std::mem::take(&mut n.attrs).into_vec();
                if keep(n.tag.text(), &mut attrs) {
                    let has = attrs.iter().position(|a| a.name == name::KALKA_ID);
                    let old = has.map(|i| attrs[i].value.clone());
                    let stays = old.as_ref().is_some_and(|v| {
                        let free = match self.by_id.get(v) {
                            Some(o) => inside.is_some_and(|i| *o == i || self.is_inside(*o, i)),
                            None => !v.is_empty(),
                        };
                        free && taken.insert(v.clone())
                    });
                    // What a drawing is made of has no use for ids: they would be most of its text.
                    let part = self.nodes[at as usize].tag.is_ink() && self.up(at).skip(1).any(|p| self.nodes[p as usize].tag == name::SVG);
                    if !stays && !part {
                        let value = self.fresh();
                        self.by_id.insert(value.clone(), at);
                        self.nodes[at as usize].attrs = match has {
                            Some(i) => {
                                attrs[i].value = value;
                                attrs.into()
                            }
                            None => std::iter::once(Attr { name: name::KALKA_ID, value }).chain(attrs).collect(),
                        };
                        at = if inner != NONE { inner } else { self.after(at, holder) };
                        continue;
                    }
                    if !stays && let Some(i) = has {
                        attrs.remove(i);
                    }
                    if !self.by_id.contains_key(attrs.iter().find(|a| a.name == name::KALKA_ID).map_or("", |a| &*a.value)) {
                        self.nodes[at as usize].attrs = attrs.into();
                        self.know(at)
                    } else {
                        self.nodes[at as usize].attrs = attrs.into()
                    }
                } else {
                    let next = self.after(at, holder);
                    self.unlink(at);
                    at = next;
                    continue;
                }
            } else {
                inner = NONE
            }
            at = if inner != NONE { inner } else { self.after(at, holder) }
        }
        holder
    }
    /// The next node of `top` once this one and all it holds are passed.
    fn after(&self, id: Id, top: Id) -> Id {
        let mut i = id;
        while i != top {
            let n = &self.nodes[i as usize];
            if n.next != NONE {
                return n.next;
            }
            i = n.parent
        }
        NONE
    }
    /// Takes a node out of one that `read_loose` made, for `insert` to put it in a page.
    pub fn loosen(&mut self, id: Id) {
        if self.nodes[id as usize].parent != NONE {
            assert!(self.page_of(id).is_none(), "what is in a page is taken out with remove");
            self.unlink(id)
        }
    }

    /// The joined shape a `<template>` holds the layers of, when that is the layer just before it.
    fn sources_of(&mut self, attrs: &str, parent: Id) -> Option<Id> {
        let id = self.children_back(parent).find(|c| self.nodes[*c as usize].kind == Kind::Element).filter(|c| self.is_joined(*c))?;
        let of = self.read_attrs(attrs, &mut vec![]).into_iter().find(|a| a.name.text() == CHILDREN_OF)?;
        (*of.value == *self.attr(id, name::KALKA_ID)).then_some(id)
    }
    /// Forgets what was read by `read_loose` and never put in a page, with all it holds.
    pub fn scrap(&mut self, id: Id) {
        self.loosen(id);
        let all: Vec<Id> = self.walk(id).collect();
        self.history.forget(&all);
        for i in all {
            let n = &mut self.nodes[i as usize];
            if let Some(k) = n.attrs.iter().find(|a| a.name == name::KALKA_ID)
                && self.by_id.get(&k.value) == Some(&i)
            {
                self.by_id.remove(&k.value);
            }
            *n = Node::new(Kind::Raw, name::NOTHING);
            self.free.push(i)
        }
    }

    fn keep_raw(&mut self, html: &str, parent: Id) {
        let mut n = Node::new(Kind::Raw, name::NOTHING);
        n.text = Some(html.into());
        let id = self.push_node(n);
        self.link(id, parent, NONE)
    }

    fn keeps_space(&self, id: Id, above: bool) -> bool {
        if self.attr(id, name::STYLE).contains("white-space") {
            let v = self.style(id, "white-space");
            if !v.is_empty() {
                return v.starts_with("pre") || v == "break-spaces";
            }
        }
        above || self.nodes[id as usize].tag == name::PRE
    }

    /// `out` is only room to work in, kept from one element to the next.
    /// The tag of an element as a page's file has it.
    pub(crate) fn tag_as_written(&mut self, tag: &str) -> String {
        let inner = tag.trim_start_matches('<').trim_end_matches('>').trim_end_matches('/');
        let name_end = inner.find(|c: char| c.is_ascii_whitespace() || c == '/').unwrap_or(inner.len());
        let mut out = format!("<{}", Name::of_tag(&inner[..name_end]).text());
        for a in self.read_attrs(&inner[name_end..], &mut vec![]).iter() {
            push_attr(&mut out, a)
        }
        out
    }
    fn read_attrs(&mut self, s: &str, out: &mut Vec<Attr>) -> Box<[Attr]> {
        out.clear();
        let b = s.as_bytes();
        let mut i = 0;
        loop {
            while i < b.len() && (is_space(b[i]) || b[i] == b'/') {
                i += 1
            }
            let start = i;
            while i < b.len() && !is_space(b[i]) && b[i] != b'=' {
                i += 1
            }
            if i == start {
                if i < b.len() {
                    // A lone `=`.
                    i += 1;
                    continue;
                }
                break;
            }
            let name = Name::of(&s[start..i]);
            while i < b.len() && is_space(b[i]) {
                i += 1
            }
            let mut value = "";
            if b.get(i) == Some(&b'=') {
                i += 1;
                while i < b.len() && is_space(b[i]) {
                    i += 1
                }
                if let Some(q @ (b'"' | b'\'')) = b.get(i).copied() {
                    let start = i + 1;
                    let end = memchr(q, &b[start..]).map_or(b.len(), |e| e + start);
                    value = &s[start..end];
                    i = end + 1
                } else {
                    let start = i;
                    while i < b.len() && !is_space(b[i]) {
                        i += 1
                    }
                    value = &s[start..i]
                }
            }
            if out.iter().all(|a| a.name != name) {
                let value = if value.contains('&') { self.share(&decode(value)) } else { self.share(value) };
                out.push(Attr { name, value })
            }
        }
        out.drain(..).collect()
    }

    // ---- writing

    /// The file of a page.
    pub fn write_page(&self, page: usize) -> String {
        let mut out = self.page_start(page);
        for c in self.children(self.pages[page].body) {
            self.write_node(c, 1, &mut out)
        }
        out.push_str(PAGE_END);
        out
    }
    /// One of the nodes right in a page's body, as the page's file writes it. With `page_start` and
    /// [`PAGE_END`] around, a save only writes again what changed.
    pub fn page_part(&self, id: Id) -> String {
        let mut out = String::new();
        self.write_node(id, 1, &mut out);
        out
    }
    /// A page's file up to its first layer.
    pub fn page_start(&self, page: usize) -> String {
        let p = &self.pages[page];
        let mut out = String::from("<!doctype html>\n<html>\n<head>\n  <meta charset=\"utf-8\">\n  <title>");
        escape_text(&mut out, &p.name);
        out.push_str("</title>\n  <link rel=\"stylesheet\" href=\"../design-system/tokens.css\">\n  <link rel=\"stylesheet\" href=\"../styles.css\">\n");
        out.push_str(&p.head);
        out.push_str("</head>\n<body data-kalka-page=\"");
        escape_attr(&mut out, &p.id);
        out.push('"');
        // What it has beside its CSS is in `project.json`.
        for a in self.nodes[p.body as usize].attrs.iter().filter(|a| !matches!(a.name, name::KALKA_PAGE | name::KALKA_PROPS)) {
            push_attr(&mut out, a)
        }
        out.push_str(">\n");
        out
    }
    /// A layer and all it holds.
    pub fn outer_html(&self, id: Id) -> String {
        let mut out = String::new();
        self.write_node(id, 0, &mut out);
        out
    }
    fn write_node(&self, id: Id, level: usize, out: &mut String) {
        out.extend(std::iter::repeat_n("  ", level));
        self.write_flat(id, level, self.is_text_layer(id), out);
        out.push('\n')
    }
    /// `flat` keeps everything on one line: blanks in text are content.
    pub(crate) fn write_flat(&self, id: Id, level: usize, flat: bool, out: &mut String) {
        let n = &self.nodes[id as usize];
        match n.kind {
            Kind::Text => return escape_text(out, n.text()),
            Kind::Raw => return out.push_str(n.text()),
            _ => {}
        }
        let tag = n.tag.text();
        out.push('<');
        out.push_str(tag);
        for a in &n.attrs {
            push_attr(out, a)
        }
        out.push('>');
        if is_void(tag) {
            return;
        }
        if flat || n.tag == name::SVG || n.tag == name::PRE || self.children(id).any(|c| self.nodes[c as usize].kind == Kind::Text) || !n.on_lines && self.shows_breaks(id) {
            for c in self.children(id).filter(|c| !self.is_source(*c)) {
                self.write_flat(c, level, true, out)
            }
        } else if n.first != NONE {
            out.push('\n');
            for c in self.children(id) {
                self.write_node(c, level + 1, out)
            }
            out.extend(std::iter::repeat_n("  ", level))
        }
        out.push_str("</");
        out.push_str(tag);
        out.push('>');
        if self.is_joined(id) {
            self.write_sources(id, level, flat, out)
        }
    }
    /// The layers a joined shape is made of, after it, where no browser paints them.
    fn write_sources(&self, id: Id, level: usize, flat: bool, out: &mut String) {
        let mut all = self.layers(id).peekable();
        if all.peek().is_none() {
            return;
        }
        let line = |out: &mut String| {
            if !flat {
                out.push('\n');
                out.extend(std::iter::repeat_n("  ", level))
            }
        };
        line(out);
        out.push_str("<template ");
        out.push_str(CHILDREN_OF);
        out.push_str("=\"");
        escape_attr(out, self.attr(id, name::KALKA_ID));
        out.push_str("\">");
        for c in all {
            line(out);
            if !flat {
                out.push_str("  ")
            }
            self.write_flat(c, level + 1, flat || self.is_text_layer(c), out)
        }
        line(out);
        out.push_str("</template>")
    }
    /// Whether a line break between this element's children would show, as a space or as itself.
    fn shows_breaks(&self, id: Id) -> bool {
        for (n, v) in decls(self.attr(id, name::STYLE)) {
            match n {
                "white-space" if v.starts_with("pre") || v == "break-spaces" => return true,
                "display" if v.contains("flex") || v.contains("grid") => return false,
                _ => {}
            }
        }
        let mut before = false;
        for c in self.children(id) {
            let shown = self.sits_in_line(c);
            if shown && before {
                return true;
            }
            before = shown
        }
        false
    }
    fn sits_in_line(&self, id: Id) -> bool {
        let mut shown = matches!(
            self.nodes[id as usize].tag(),
            "a" | "span" | "b" | "i" | "em" | "strong" | "code" | "small" | "u" | "s" | "sub" | "sup" | "mark" | "label" | "button" | "input" | "select" | "img" | "svg" | "abbr" | "time" | "kbd"
        );
        for (n, v) in decls(self.attr(id, name::STYLE)) {
            match n {
                "display" => shown = v.starts_with("inline"),
                "position" if v == "absolute" || v == "fixed" => return false,
                _ => {}
            }
        }
        shown
    }
}

fn push_attr(out: &mut String, a: &Attr) {
    out.push(' ');
    out.push_str(a.name.text());
    if !a.value.is_empty() {
        // As the official app writes JSON: between apostrophes, readable.
        if a.value.contains('"') && !a.value.contains('\'') {
            out.push_str("='");
            out.push_str(&a.value.replace('&', "&amp;"));
            out.push('\'')
        } else {
            out.push_str("=\"");
            escape_attr(out, &a.value);
            out.push('"')
        }
    }
}
pub fn escape_attr(out: &mut String, s: &str) {
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '"' => out.push_str("&quot;"),
            _ => out.push(c),
        }
    }
}
pub fn escape_text(out: &mut String, s: &str) {
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            _ => out.push(c),
        }
    }
}

/// Runs of blanks become one space, as HTML shows them.
pub(crate) fn collapse(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut was = false;
    for c in s.chars() {
        let blank = matches!(c, ' ' | '\n' | '\t' | '\r');
        if !blank {
            out.push(c)
        } else if !was {
            out.push(' ')
        }
        was = blank
    }
    out
}

/// The names of the signs and of the letters with an accent, from `\u{a0}` on, one after the other.
const LATIN: &str = "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml";

fn entity(name: &str) -> Option<char> {
    Some(match name {
        "amp" => '&',
        "lt" => '<',
        "gt" => '>',
        "quot" => '"',
        "apos" => '\'',
        "trade" => '™',
        "hellip" => '…',
        "ndash" => '–',
        "mdash" => '—',
        "lsquo" => '‘',
        "rsquo" => '’',
        "ldquo" => '“',
        "rdquo" => '”',
        "rarr" => '→',
        "larr" => '←',
        "uarr" => '↑',
        "darr" => '↓',
        "bull" => '•',
        "euro" => '€',
        "hearts" => '♥',
        "check" => '✓',
        "star" => '☆',
        "starf" => '★',
        "oelig" => 'œ',
        "OElig" => 'Œ',
        _ => {
            if let Some(i) = LATIN.split(' ').position(|n| n == name) {
                return char::from_u32(0xa0 + i as u32);
            }
            let n = name.strip_prefix('#')?;
            let v = match n.strip_prefix(['x', 'X']) {
                Some(h) => u32::from_str_radix(h, 16).ok()?,
                None => n.parse().ok()?,
            };
            char::from_u32(v).filter(|c| *c != '\0')?
        }
    })
}

/// Words as one reads them: `&eacute;` is an é.
pub fn decode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        let known = rest.find(';').filter(|e| *e <= 10).and_then(|e| Some((entity(&rest[1..e])?, e)));
        match known {
            Some((c, e)) => {
                out.push(c);
                rest = &rest[e + 1..]
            }
            None => {
                out.push('&');
                rest = &rest[1..]
            }
        }
    }
    out.push_str(rest);
    out
}

/// What the head holds that Kalka does not write itself, one tag a line, and the title.
fn kept_head(before: &str) -> (String, String) {
    let (mut out, mut title) = (String::new(), String::new());
    let Some(at) = before.find("<head") else { return (out, title) };
    let start = (tag_end(before, at) + 1).min(before.len());
    let end = before.find("</head").unwrap_or(before.len()).max(start);
    let head = &before[start..end];
    let mut i = 0;
    while let Some(open) = from(head, "<", i) {
        let mut stop = (tag_end(head, open) + 1).min(head.len());
        let tag = &head[open..stop];
        if let Some(name) = ["title", "style", "script", "noscript"].into_iter().find(|n| tag[1..].starts_with(n)) {
            let close = from(head, &format!("</{name}"), stop).unwrap_or(head.len());
            if name == "title" {
                title = decode(head[stop..close].trim())
            }
            stop = (tag_end(head, close) + 1).min(head.len())
        }
        let ours = tag.starts_with("<title") || tag.contains("charset=") || tag.contains("styles.css") || tag.contains("tokens.css");
        if !ours {
            out.push_str("  ");
            out.push_str(&head[open..stop]);
            out.push('\n')
        }
        i = stop.max(open + 1)
    }
    (out, title)
}

#[cfg(test)]
mod tests {
    use super::*;

    const PAGE: &str = "<!doctype html>
<html>
<head>
  <meta charset=\"utf-8\">
  <title>A &amp; B</title>
  <link rel=\"stylesheet\" href=\"../design-system/tokens.css\">
  <link rel=\"stylesheet\" href=\"../styles.css\">
  <link rel=\"stylesheet\" href=\"../fonts/fonts.css\">
</head>
<body data-kalka-page=\"0:3\">
  <div data-kalka-id=\"0:4\" data-kalka-props='{\"x\":1}' class=\"a b\">
    <p>One <b>two</b> &lt;three&gt;</p>
    <img src=\"a.png\">
    <div hidden></div>
  </div>
  <!-- kept -->
</body>
</html>
";

    #[test]
    fn a_page_is_written_as_it_was_read() {
        let mut d = Doc::new();
        let (body, r) = d.read_page(PAGE);
        assert_eq!((r.title.as_str(), r.id.as_str()), ("A & B", "0:3"));
        assert_eq!(r.head, "  <link rel=\"stylesheet\" href=\"../fonts/fonts.css\">\n");
        d.read_in_page(crate::Page { id: r.id, name: r.title, file: "pages/a.html".into(), body, head: r.head, internal: false });
        assert_eq!(d.write_page(0), PAGE);
        let a = d.by_kalka_id("0:4").unwrap();
        assert_eq!(d.artboard_of(d.children(a).next().unwrap()), Some(a));
        assert_eq!(d.text_of(a), "One two <three>");
    }

    #[test]
    fn what_an_instance_changed_follows_the_ids_its_layers_get() {
        let mut d = Doc::new();
        let (body, r) = d.read_page("<body data-kalka-id='k:1'></body>");
        d.read_in_page(crate::Page { id: r.id, name: r.title, file: "pages/a.html".into(), body, head: r.head, internal: false });
        let one = r#"<div data-kalka-id="i" data-kalka-props='{"componentId":"l","instanceOverrides":{"descendants":{"$$map":[["l",{}]]}}}'><p data-kalka-id="l">x</p></div>"#;
        // Its ids are free: it comes back as itself.
        let first = d.read_layers(one)[0];
        assert!(d.outer_html(first).contains("[\"l\",{}]"));
        d.insert(first, body, NONE);
        let again = d.read_layers(one)[0];
        let own = d.children(again).next().map(|c| d.attr(c, name::KALKA_ID).to_string()).unwrap();
        let html = d.outer_html(again);
        // What it is a copy of stays, and no layer has the id of a page.
        assert!(own != "l" && own != "k:1" && html.contains(&format!("[\"{own}\",{{}}]")) && html.contains("\"componentId\":\"l\""), "{html}");
    }

    #[test]
    fn broken_markup_is_read_all_the_same() {
        let mut d = Doc::new();
        let (b, _) = d.read_page("<div><p>a</b></div>< 5 <x-y a=1 b='2\" c>&bad; &#x41;<br/>");
        assert_eq!(d.text_of(b), "a< 5 ");
        let mut d = Doc::new();
        let (b, _) = d.read_page("<p>&bad; &#x41;<br/>z</p></p></div>");
        assert_eq!(d.text_of(b), "&bad; Az");
        for s in ["<", "<a", "</", "<!--", "<a b=\"", "<script>", "<a =", "<body", "é<"] {
            Doc::new().read_page(s);
        }
    }

    #[test]
    fn what_comes_from_outside_has_ids_of_its_own() {
        let mut d = Doc::new();
        let (body, _) = d.read_page("<body><div data-kalka-id='k:1'><p data-kalka-id='k:2'>a</p></div><b data-kalka-id='k:3'></b></body>");
        d.read_in_page(crate::Page { id: "p".into(), name: "P".into(), file: "pages/p.html".into(), body, head: "".into(), internal: false });
        let one = d.by_kalka_id("k:1").unwrap();
        let html = "<i data-kalka-id='k:2'><script-x><u></u></script-x></i><s data-kalka-id='k:3'><svg data-kalka-id='k:9'><path data-kalka-id='k:2'/></svg></s><em data-kalka-id='k:2'></em>";
        let ids = |d: &Doc, top: Id| d.walk(top).skip(1).map(|i| format!("{}{}", d.node(i).tag(), d.attr(i, name::KALKA_ID))).collect::<Vec<_>>();
        let mut keep = |tag: &str, _: &mut Vec<Attr>| tag != "script-x";
        let new = d.read_loose(html, Some(one), &mut keep);
        assert_eq!(ids(&d, new), ["ik:2", "sk:11", "svgk:9", "path", "emk:12"]);
        let new = d.read_loose(html, None, &mut keep);
        assert_eq!(ids(&d, new), ["ik:13", "sk:14", "svgk:15", "path", "emk:16"]);
        // The document's layers are still found by theirs.
        assert_eq!(d.text_of(d.by_kalka_id("k:2").unwrap()), "a");
        assert!(d.by_kalka_id("k:3").is_some());
        let first = d.children(new).next().unwrap();
        d.loosen(first);
        d.insert(first, one, NONE);
        assert_eq!(d.by_kalka_id("k:13"), Some(first));
    }

    #[test]
    fn white_space_that_shows_is_kept() {
        let mut d = Doc::new();
        let (b, _) = d.read_page("<p style=\"white-space: pre-wrap\">a\n  b</p><p>a\n  b</p>");
        let t: Vec<String> = d.children(b).map(|c| d.text_of(c)).collect();
        assert_eq!(t, ["a\n  b", "a b"]);
    }

    #[test]
    fn capitals_and_quotes_read_as_a_browser_does() {
        let mut d = Doc::new();
        let (b, _) = d.read_page("<DIV Title='a > \"b\"' data-x=\"it's > c\"><P>one</P ><Img src=a.png></DIV><b title=\"never closed><i>");
        let own = d.outer_html(d.children(b).next().unwrap());
        assert_eq!(own, "<div Title='a > \"b\"' data-x=\"it's > c\">\n  <p>one</p>\n  <img src=\"a.png\">\n</div>\n");
        assert_eq!(d.children(b).count(), 2);
    }
}
