// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A design drawn while its model still writes it: each time there is more, the same layers grow. It is all
//! one step of undo with the call that ends it, even when several agents draw at once.
use crate::desk::{Args, Desk, Own, Worker, find_by_name};
use crate::write::{self, At};
use kalka_doc::{Doc, Id, NONE};
use serde_json::{Map, Value};
use std::sync::atomic::{AtomicU64, Ordering};

/// Whose steps are whose: no two designs have the same number.
static NUMBER: AtomicU64 = AtomicU64::new(1);

#[derive(Debug)]
pub(crate) struct Draft {
    call: String,
    /// The HTML as far as it was drawn.
    html: String,
    pub(crate) roots: Vec<Id>,
    pub(crate) by: u64,
    pub(crate) at: At,
    /// The document before it.
    pub(crate) from: u64,
    /// The person took it out, or it cannot be drawn: the call itself will tell.
    ended: bool,
}

impl Worker {
    /// Draws what a call to `tool` holds so far. True when the document changed.
    pub fn draw(&mut self, desk: &mut dyn Desk, call: &str, tool: &str, args: &Map<String, Value>) -> bool {
        let a = Args(args);
        // What is there already changes at once, when all is known: never through states of half a design.
        if tool != "write_html" || a.has("replace_id") || desk.doc().is_editing() {
            return false;
        }
        let html = a.text_or("html");
        let now = so_far(html);
        let known = self.drafts.iter().position(|d| d.call == call);
        if known.is_some_and(|i| self.drafts[i].ended || self.drafts[i].html.len() >= now.len()) || now.is_empty() {
            return false;
        }
        let from = desk.doc().rev();
        if known.is_none() && if self.ended.0.is_empty() { self.ended.1.starts_with(html) } else { self.ended.0 == call } {
            return false;
        }
        // While nothing is there, its place is that of now.
        if let Some(i) = known.filter(|i| self.drafts[*i].roots.is_empty()) {
            self.drafts.remove(i);
        }
        let known = self.drafts.iter().position(|d| d.call == call);
        let mut one = match known {
            Some(i) => self.drafts.remove(i),
            None => {
                let parent = if a.has("parent_id") { find_by_name(desk, a.text_or("parent_id")).ok() } else { None };
                if a.has("parent_id") && parent.is_none() {
                    return false;
                }
                let Ok(at) = write::at(desk, &a, parent) else { return false };
                Draft { call: call.into(), html: String::new(), roots: vec![], by: NUMBER.fetch_add(1, Ordering::Relaxed), at, from, ended: false }
            }
        };
        if one.roots.iter().any(|r| desk.doc().page_of(*r).is_none()) {
            one.ended = true;
            self.drafts.push(one);
            return false;
        }
        let d = desk.doc_mut();
        d.begin("Write HTML");
        let drawn = write::lay(d, &now, a.text_or("name"), &one.at, &one.roots, false);
        match drawn {
            Ok(l) => {
                one.roots = l.roots;
                d.commit_as(one.by)
            }
            Err(_) => d.cancel(),
        }
        one.html = html[..now.len().min(html.len())].into();
        for r in &one.roots {
            self.at_work_on(*r);
            desk.doc().artboard_of(*r).into_iter().for_each(|b| self.note(b))
        }
        self.drafts.push(one);
        desk.doc().rev() != from
    }

    /// The draft the call that writes `html` there was drawn as.
    pub(crate) fn drawn(&mut self, d: &mut Doc, html: &str, at: &At) -> Option<Draft> {
        let i = self.drafts.iter().position(|o| !o.ended && !o.roots.is_empty() && html.starts_with(&o.html))?;
        let one = self.drafts.remove(i);
        self.ended.0.clone_from(&one.call);
        if one.at.is_in(at) && one.roots.iter().all(|r| d.page_of(*r).is_some()) {
            return Some(one);
        }
        // It said where it goes only after its HTML: it is drawn again there.
        for r in one.roots {
            if d.page_of(r).is_some() {
                d.remove(r)
            }
        }
        None
    }

    /// Calls that will not be made after all: what was drawn of them goes. All of them without a list.
    pub fn forget(&mut self, desk: &mut dyn Desk, calls: Option<&[String]>) {
        let (gone, stay): (Vec<Draft>, Vec<Draft>) = std::mem::take(&mut self.drafts).into_iter().partition(|d| calls.is_none_or(|c| c.contains(&d.call)));
        self.drafts = stay;
        for g in gone {
            self.on.retain(|o| !g.roots.contains(o));
            let on: Vec<Id> = g.roots.iter().filter_map(|r| desk.doc().artboard_of(*r)).collect();
            self.unwrite(&on);
            erase(desk.doc_mut(), &g)
        }
    }
    /// The turn is over: what is drawn of a call the person stopped stays, a step like the others.
    pub fn leave(&mut self, desk: &dyn Desk) {
        let left: Vec<Draft> = self.drafts.drain(..).filter(|d| !d.roots.is_empty()).collect();
        for d in left {
            let on: Vec<Id> = d.roots.iter().filter_map(|r| desk.doc().artboard_of(*r)).collect();
            on.iter().for_each(|b| self.note(*b));
            self.steps.push(Own { from: d.from, to: desk.doc().rev(), by: d.by, on });
            self.undone.clear()
        }
        self.rest()
    }
}

pub(crate) fn erase(d: &mut Doc, g: &Draft) {
    // Where the person is in the middle of something, it stays for them to delete.
    if d.is_editing() || d.take_back(g.by) {
        return;
    }
    d.begin("Write HTML");
    for r in &g.roots {
        if d.page_of(*r).is_some() {
            d.remove(*r)
        }
    }
    d.commit_as(g.by)
}

impl At {
    /// The same layer, at the same place in it.
    fn is_in(&self, o: &At) -> bool {
        self.above == o.above && (self.before == NONE) == (o.before == NONE)
    }
}

/// As much of a page being written as can be read: up to the last whole tag, and the last whole rule.
fn so_far(html: &str) -> String {
    let b = html.as_bytes();
    let has = |i: usize, w: &str| html.get(i..i + w.len()).is_some_and(|s| s.eq_ignore_ascii_case(w));
    let mut i = 0;
    while i < b.len() {
        if b[i] != b'<' {
            i += 1;
            continue;
        }
        if html[i..].starts_with("<!--") {
            match html[i..].find("-->") {
                Some(e) => i += e + 3,
                None => return html[..i].into(),
            }
            continue;
        }
        // The end of the tag, past those in quotes.
        let mut quote = 0;
        let end = b[i..].iter().position(|c| {
            match *c {
                b'"' | b'\'' if quote == 0 => quote = *c,
                c if c == quote => quote = 0,
                b'>' => return quote == 0,
                _ => {}
            }
            false
        });
        let Some(end) = end.map(|e| i + e + 1) else { return html[..i].into() };
        let whole = |tag: &str| has(i + 1, tag) && !b.get(i + 1 + tag.len()).is_some_and(u8::is_ascii_alphanumeric);
        if let Some(tag) = ["style", "script"].into_iter().find(|t| whole(t)) {
            let close = format!("</{tag}");
            match (end..b.len()).find(|j| b[*j] == b'<' && has(*j, &close)) {
                Some(j) => i = j,
                None if tag == "style" => return html[..end + rules_so_far(&html[end..])].into(),
                None => return html[..i].into(),
            }
            continue;
        }
        i = end
    }
    // `&eacu` would be read as these letters.
    match html.rfind('&') {
        Some(a) if html.len() - a < 12 && !html[a..].contains([';', ' ', '<']) => html[..a].into(),
        _ => html.into(),
    }
}
/// Where the last rule that is not inside another ends.
fn rules_so_far(css: &str) -> usize {
    let (mut deep, mut last) = (0i32, 0);
    for (i, c) in css.bytes().enumerate() {
        match c {
            b'{' => deep += 1,
            b'}' => {
                deep -= 1;
                if deep == 0 {
                    last = i + 1
                }
            }
            _ => {}
        }
    }
    last
}

#[cfg(test)]
mod tests {
    use super::so_far;

    #[test]
    fn only_what_is_whole_is_drawn() {
        for (html, is) in [
            ("<div", ""),
            ("<div style=\"a:1", ""),
            ("<div title=\"a>b\" sty", ""),
            ("<div title=\"a>b\">Hel", "<div title=\"a>b\">Hel"),
            ("<p>One</", "<p>One"),
            ("<p>Caf&eac", "<p>Caf"),
            ("<p>A & b", "<p>A & b"),
            ("<style>.a{b:c}.d{e", "<style>.a{b:c}"),
            ("<style>.a{b:c}@media x{.d{e:f}", "<style>.a{b:c}"),
            ("<style>a>b{c:d}</style><p>", "<style>a>b{c:d}</style><p>"),
            ("<b>x</b><script>if (a<b) ", "<b>x</b>"),
            ("<b>x</b><!-- <p>", "<b>x</b>"),
        ] {
            assert_eq!(so_far(html), is, "{html}")
        }
    }
}
