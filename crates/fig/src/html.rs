// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The HTML of a page, being written.
use kalka_doc::{escape_attr, escape_text};
use std::fmt::Write;

#[derive(Default)]
pub struct Html {
    out: String,
    /// The last tag still takes attributes.
    in_tag: bool,
    /// Attributes known only once what is inside is written: where they go, and what they are.
    late: Vec<(usize, String)>,
    /// Gradients and cut-outs so far, to name them.
    defs: u32,
}

fn push_attr(out: &mut String, name: &str, value: &str) {
    // JSON is full of quotes: apostrophes around leave them as they are.
    let json = value.contains('"') && !value.contains('\'');
    let _ = write!(out, " {name}={}", if json { '\'' } else { '"' });
    if json { out.push_str(&value.replace('&', "&amp;")) } else { escape_attr(out, value) }
    out.push(if json { '\'' } else { '"' })
}

/// Where an attribute may still be added once the element is closed.
#[derive(Clone, Copy)]
pub struct Later(usize);

impl Html {
    fn end_tag(&mut self) {
        if std::mem::take(&mut self.in_tag) {
            self.out.push('>')
        }
    }
    pub fn open(&mut self, tag: &str) {
        self.end_tag();
        self.out.push('<');
        self.out.push_str(tag);
        self.in_tag = true
    }
    /// An attribute of the element just opened; an empty value adds none.
    pub fn attr(&mut self, name: &str, value: &str) {
        if !value.is_empty() {
            push_attr(&mut self.out, name, value)
        }
    }
    /// An attribute that says something by being there.
    pub fn flag(&mut self, name: &str) {
        self.out.push(' ');
        self.out.push_str(name)
    }
    pub fn len(&self) -> usize {
        self.out.len()
    }
    pub fn later(&mut self) -> Later {
        Later(self.out.len())
    }
    pub fn attr_at(&mut self, at: Later, name: &str, value: &str) {
        let mut s = String::new();
        push_attr(&mut s, name, value);
        self.late.push((at.0, s))
    }
    pub fn text(&mut self, s: &str) {
        self.end_tag();
        escape_text(&mut self.out, s)
    }
    pub fn close(&mut self, tag: &str) {
        self.end_tag();
        self.out.push_str("</");
        self.out.push_str(tag);
        self.out.push('>')
    }
    /// Ends an element HTML never closes, such as an image.
    pub fn close_void(&mut self) {
        self.end_tag()
    }
    pub fn def_id(&mut self) -> String {
        self.defs += 1;
        format!("fig-{}", self.defs)
    }
    pub fn finish(&mut self) -> String {
        self.end_tag();
        let from = std::mem::take(&mut self.out);
        if self.late.is_empty() {
            return from;
        }
        self.late.sort_by_key(|l| l.0);
        let mut out = String::with_capacity(from.len() + self.late.iter().map(|l| l.1.len()).sum::<usize>());
        let mut done = 0;
        for (at, s) in self.late.drain(..) {
            out.push_str(&from[done..at]);
            out.push_str(&s);
            done = at
        }
        out.push_str(&from[done..]);
        out
    }
}
