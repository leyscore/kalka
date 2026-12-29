// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What Vue and Svelte write otherwise than Astro and React: what is drawn or not, or once for each entry of a list, is
//! said by a block (`{#if}`, `<template v-if>`) or by the element itself (`v-for`). It is read here as the same nodes.
use super::*;

/// `person-card` is `PersonCard`.
pub fn pascal(name: &str) -> String {
    name.split('-').map(|p| p[..p.chars().next().map_or(0, char::len_utf8)].to_uppercase() + &p[p.chars().next().map_or(0, char::len_utf8)..]).collect()
}
/// `bigTitle` is `big-title`.
pub fn dashed(name: &str) -> String {
    name.chars().flat_map(|c| c.is_uppercase().then_some('-').into_iter().chain(c.to_lowercase())).collect()
}
/// Where this sign is, out of all that opens and closes.
fn apart(t: &str, sign: &str) -> Option<usize> {
    let mut deep = 0i32;
    let mut quote = None;
    for (i, c) in t.char_indices() {
        match (quote, c) {
            (Some(q), _) if q == c => quote = None,
            (Some(_), _) => {}
            _ if deep == 0 && t[i..].starts_with(sign) => return Some(i),
            (None, '"' | '\'' | '`') => quote = Some(c),
            (None, '(' | '[' | '{') => deep += 1,
            (None, ')' | ']' | '}') => deep -= 1,
            _ => {}
        }
    }
    None
}
/// The first of `item, index`, and nothing of `(item.id)`.
fn first(t: &str) -> String {
    let t = t.trim();
    let t = &t[..apart(t, ",").unwrap_or(t.len())];
    t[..t.find('(').filter(|i| *i > 0).unwrap_or(t.len())].trim().into()
}
impl Reader<'_> {
    /// Code that holds no element, whatever the file is.
    pub(super) fn plain(&mut self, from: usize, up: usize, stop: Option<u8>) -> usize {
        if matches!(self.lang, Lang::Vue | Lang::Svelte) {
            let lang = std::mem::replace(&mut self.lang, Lang::Plain);
            let end = self.code(from, up, stop);
            self.lang = lang;
            end
        } else {
            self.code(from, up, stop)
        }
    }
    /// The code of a file that is one component.
    pub(super) fn script(&mut self, at: Range<usize>) {
        let (t, b, lang) = (self.t, self.b, self.lang);
        self.t = &t[..at.end];
        self.b = self.t.as_bytes();
        self.lang = Lang::Plain;
        self.code(at.start, 0, None);
        (self.t, self.b, self.lang) = (t, b, lang)
    }
    /// The words of an attribute of Svelte, that can hold code: `"card {big ? 'big' : ''}"`. Gives where they end, and
    /// whether they do.
    pub(super) fn mixed(&mut self, from: usize, quote: u8, me: usize) -> (usize, bool) {
        let (mut i, mut works) = (from, false);
        while i < self.b.len() && self.b[i] != quote {
            if self.b[i] == b'{' {
                works = true;
                i = self.plain(i + 1, me, Some(b'}'))
            }
            i += 1
        }
        (i.min(self.b.len()), works)
    }
    /// `{#if …}`, `{#each …}`, `{@render …}`: says where it ends.
    pub(super) fn block(&mut self, from: usize, up: usize) -> usize {
        let after = |i: usize, b: &[u8]| (i + 1).min(b.len());
        let head = self.plain(from + 2, up, Some(b'}'));
        let end = after(head, self.b);
        let said = &self.t[from + 2..head];
        let (word, rest) = said.split_once(char::is_whitespace).unwrap_or((said, ""));
        if self.b[from + 1] == b'@' {
            let name = rest.trim().split(['(', '?']).next().unwrap_or_default().trim().trim_start_matches("props.");
            match word {
                // What it was given to hold.
                "render" if !name.is_empty() && name.chars().all(|c| c.is_alphanumeric() || matches!(c, '_' | '$')) => {
                    let mut n = Node { name: "slot".into(), up, open: from..end, inner: end..end, end, ..Node::default() };
                    if name != "children" {
                        let at = from + self.t[from..].find(name).unwrap_or(0);
                        n.attrs.push(Attr { name: "name".into(), all: at..at + name.len(), value: Val::Words(at..at + name.len()) })
                    }
                    self.add(n);
                }
                // These draw nothing.
                "const" | "debug" => {}
                _ => {
                    self.add(Node { kind: Kind::Code, up, open: from..from + 1, inner: from + 1..head, end, ..Node::default() });
                }
            }
            return end;
        }
        let kind = format!("#{word}");
        let mut n = Node { kind: Kind::Code, name: kind.clone(), up, open: from..end, ..Node::default() };
        match word {
            "each" => {
                let (list, one) = apart(rest, " as ").map_or((rest, ""), |i| (&rest[..i], &rest[i + 4..]));
                n.list = Some((list.trim().into(), first(one)))
            }
            "snippet" => {
                let name = rest.trim().split(['(', '<']).next().unwrap_or_default().trim();
                let at = from + self.t[from..].find(name).unwrap_or(0);
                if name != "children" {
                    n.attrs.push(Attr { name: "slot".into(), all: at..at + name.len(), value: Val::Words(at..at + name.len()) })
                }
            }
            _ => {}
        }
        let (mut me, mut i, mut each) = (self.add(n), end, word == "each");
        loop {
            self.blocks += 1;
            let (to, _) = self.page(i, me, "");
            self.blocks -= 1;
            let n = &mut self.out.all[me];
            (n.inner, n.end) = (i..to, to);
            for e in self.out.elements(me) {
                let n = &mut self.out.all[e];
                n.many |= each || word == "snippet";
                n.maybe |= !each && matches!(word, "if" | "await" | "each")
            }
            if self.t[to..].starts_with("{:") {
                let head = self.plain(to + 2, up, Some(b'}'));
                i = after(head, self.b);
                each = false;
                me = self.add(Node { kind: Kind::Code, name: kind.clone(), up, open: to..i, ..Node::default() });
                continue;
            }
            // Its end, unless what holds it ends before.
            if self.t[to..].starts_with("{/") {
                let end = self.t[to..].find('}').map_or(self.b.len(), |e| to + e + 1);
                self.out.all[me].end = end;
                return end;
            }
            return to;
        }
    }
    /// How Vue says the name of an attribute whose value is code.
    pub(super) fn bound(name: &str) -> Option<&str> {
        let n = name.strip_prefix("v-bind:").or_else(|| name.strip_prefix(':'))?;
        Some(n.split('.').next().unwrap_or(n)).filter(|n| !n.starts_with('['))
    }
}
impl Code {
    /// What the elements of Vue say themselves of how they are drawn.
    pub(super) fn vue(&mut self, text: &str) {
        for i in 1..self.all.len() {
            if self.all[i].kind != Kind::Element {
                continue;
            }
            let words = |a: &Attr| match &a.value {
                Val::Words(at) => text[at.clone()].to_string(),
                _ => String::new(),
            };
            let n = &self.all[i];
            let list = n.attr("v-for").map(words).and_then(|t| {
                let (at, len) = apart(&t, " in ").or_else(|| apart(&t, " of ")).map(|i| (i, 4))?;
                let one = t[..at].trim();
                let one = one.strip_prefix('(').and_then(|o| o.strip_suffix(')')).unwrap_or(one);
                Some((t[at + len..].trim().to_string(), first(one)))
            });
            let maybe = n.attrs.iter().any(|a| matches!(a.name.as_str(), "v-if" | "v-else-if" | "v-else"));
            let own = n.name.contains('-') && self.imports.iter().any(|m| m.name == pascal(&n.name));
            let slot = n.attrs.iter().find_map(|a| {
                let name = a.name.strip_prefix('#').or_else(|| a.name.strip_prefix("v-slot:"))?;
                let end = a.all.start + a.name.len();
                (name != "default").then(|| Attr { name: "slot".into(), all: a.all.clone(), value: Val::Words(end - name.len()..end) })
            });
            let shell = n.name == "template";
            let n = &mut self.all[i];
            n.many |= list.is_some();
            n.maybe |= maybe;
            n.own = own;
            n.list = list;
            if shell {
                n.kind = Kind::Code;
                n.name = "#template".into();
                n.attrs.extend(slot)
            }
        }
        for i in 1..self.all.len() {
            let (many, maybe) = (self.all[i].many, self.all[i].maybe);
            if self.all[i].name == "#template" {
                for e in self.elements(i) {
                    self.all[e].many |= many;
                    self.all[e].maybe |= maybe
                }
            }
        }
        // The page is what the first one holds.
        let Some(at) = self.all[0].below.iter().position(|n| self.all[*n].name == "#template") else { return };
        let shell = self.all[0].below[at];
        let below = std::mem::take(&mut self.all[shell].below);
        for n in &below {
            self.all[*n].up = 0
        }
        self.all[0].below.splice(at..at + 1, below);
    }
    /// The words of Solid for the same: `<For each={days}>{(day) => …}</For>`, `<Show when={…}>`.
    pub(super) fn solid(&mut self, text: &str) {
        for i in 1..self.all.len() {
            let n = &self.all[i];
            let maybe = matches!(n.name.as_str(), "Show" | "Match");
            let list = match n.attr("each").map(|a| &a.value) {
                Some(Val::Code(at)) if matches!(n.name.as_str(), "For" | "Index") => text[at.clone()].trim().to_string(),
                _ if maybe => String::new(),
                _ => continue,
            };
            for c in n.below.clone() {
                if self.all[c].kind == Kind::Code && !maybe {
                    let t = &text[self.all[c].inner.clone()];
                    let one = t.split("=>").next().unwrap_or_default().trim();
                    self.all[c].list = Some((list.clone(), first(one.strip_prefix('(').and_then(|o| o.strip_suffix(')')).unwrap_or(one))))
                }
                let all = if self.all[c].kind == Kind::Code { self.elements(c) } else { vec![c] };
                for e in all {
                    self.all[e].many |= !maybe;
                    self.all[e].maybe |= maybe
                }
            }
        }
    }
}
