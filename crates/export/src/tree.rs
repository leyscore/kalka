// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Markup ready to be written, in no language yet: HTML, Astro, React, Liquid and PHP each say it their way,
//! through a [`Tongue`]. What repeats may be a part, used with what differs each time.
use crate::markup::is_flag;
use crate::sheet::pad;
use kalka_doc::{Id, escape_attr, escape_text, is_void};

/// A piece of text: as it is, or what a part is given for one of its properties.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Say {
    Is(String),
    Prop(usize),
}
impl Say {
    pub fn is(&self) -> &str {
        if let Say::Is(s) = self { s } else { "" }
    }
}
impl From<&str> for Say {
    fn from(s: &str) -> Say {
        Say::Is(s.into())
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Node {
    Tag(Tag),
    Text(Say),
    /// Markup kept as the document has it: a `<style>`, a comment.
    Raw(String),
    Use(Use),
    /// Where the elements a part is given for a property go.
    Slot(usize),
}
#[derive(Clone, Debug)]
pub struct Tag {
    /// The layer it is.
    pub layer: Id,
    pub tag: String,
    pub attrs: Vec<(String, Say)>,
    pub kids: Vec<Node>,
    /// Whether its children may each have a line.
    pub lines: bool,
}
/// Two layers that say the same are the same markup.
impl PartialEq for Tag {
    fn eq(&self, o: &Tag) -> bool {
        self.tag == o.tag && self.attrs == o.attrs && self.kids == o.kids
    }
}
impl Tag {
    pub fn get(&self, name: &str) -> Option<&Say> {
        self.attrs.iter().find(|a| a.0 == name).map(|a| &a.1)
    }
    pub fn set(&mut self, name: &str, value: &str) {
        match self.attrs.iter_mut().find(|a| a.0 == name) {
            Some(a) => a.1 = value.into(),
            None => self.attrs.push((name.into(), value.into())),
        }
    }
}
/// A part where it is used, with what it is given: one for each of its properties.
#[derive(Clone, Debug, PartialEq)]
pub struct Use {
    pub part: usize,
    pub given: Vec<Given>,
}
#[derive(Clone, Debug, PartialEq)]
pub enum Given {
    Say(Say),
    Nodes(Vec<Node>),
}

/// How a language writes each thing.
pub trait Tongue {
    /// An element is about to be written.
    fn open(&mut self, _: &Tag) {}
    fn text(&mut self, out: &mut String, say: &Say);
    fn attr(&mut self, out: &mut String, tag: &Tag, name: &str, value: &Say);
    fn raw(&mut self, out: &mut String, markup: &str);
    fn part(&mut self, out: &mut String, u: &Use, level: usize);
    fn slot(&mut self, out: &mut String, prop: usize);
    /// Writes the first of these nodes as one thing, and says how many they were: none unless they are a list to it.
    fn list(&mut self, _: &mut String, _: &[Node], _level: usize) -> usize {
        0
    }
    /// How an element that holds nothing ends.
    fn void_end(&self) -> &'static str {
        ">"
    }
    /// Whether every element that is empty may end so.
    fn closes_empty(&self) -> bool {
        false
    }
}

/// Writes a node from where the line is. `flat`: with no line of its own inside.
pub fn write(node: &Node, level: usize, flat: bool, t: &mut dyn Tongue, out: &mut String) {
    let n = match node {
        Node::Tag(n) => n,
        Node::Text(s) => return t.text(out, s),
        Node::Raw(s) => return t.raw(out, s),
        Node::Use(u) => return t.part(out, u, level),
        Node::Slot(p) => return t.slot(out, *p),
    };
    t.open(n);
    out.push('<');
    out.push_str(&n.tag);
    for (k, v) in &n.attrs {
        t.attr(out, n, k, v)
    }
    if is_void(&n.tag) || t.closes_empty() && n.kids.is_empty() {
        return out.push_str(t.void_end());
    }
    out.push('>');
    let lines = !flat && n.lines && !n.kids.is_empty();
    write_all(&n.kids, level + 1, !lines, t, out);
    if lines {
        out.push('\n');
        pad(out, level)
    }
    out.push_str("</");
    out.push_str(&n.tag);
    out.push('>')
}
/// Nodes one after the other, each on a line of its own unless `flat`.
pub fn write_all(all: &[Node], level: usize, flat: bool, t: &mut dyn Tongue, out: &mut String) {
    let mut i = 0;
    while let Some(n) = all.get(i) {
        if !flat {
            out.push('\n');
            pad(out, level)
        }
        match t.list(out, &all[i..], level) {
            0 => write(n, level, flat, t, out),
            many => i += many - 1,
        }
        i += 1
    }
}

/// HTML as browsers read it. It has no parts.
pub struct Html;
impl Tongue for Html {
    fn text(&mut self, out: &mut String, say: &Say) {
        escape_text(out, say.is())
    }
    fn attr(&mut self, out: &mut String, _: &Tag, name: &str, value: &Say) {
        push_attr(out, name, value.is())
    }
    fn raw(&mut self, out: &mut String, markup: &str) {
        out.push_str(markup)
    }
    fn part(&mut self, _: &mut String, _: &Use, _: usize) {}
    fn slot(&mut self, _: &mut String, _: usize) {}
}
/// An attribute as HTML writes it.
pub fn push_attr(out: &mut String, name: &str, value: &str) {
    out.push(' ');
    out.push_str(name);
    if value.is_empty() && is_flag(name) {
        return;
    }
    out.push_str("=\"");
    escape_attr(out, value);
    out.push('"')
}
