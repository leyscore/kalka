// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What other people do to a document while it is open here. It is no step of this person's undo, which
//! only takes back what they did themselves, and leaves what others changed since.
use crate::edit::Op;
use crate::model::{Attr, Doc, Id, Kind, Node, Page};
use crate::name::Name;
use std::collections::HashMap;

/// A text of the document that has parts, of which two people may each change one.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Said<'a> {
    Attr(Name),
    Sheet,
    Text(&'a str),
}

/// Others made `was` into `now`; a step here made `old` into `new`. Gives both as they would be had the
/// others gone first: only what the step itself changed stays between them. `None` when the text is one
/// whole.
pub type Carry = fn(what: Said, was: &str, now: &str, old: &str, new: &str) -> Option<(String, String)>;

impl Doc {
    /// Everything `f` does is what other people did. A step that is open here goes on.
    pub fn others(&mut self, carry: Carry, f: impl FnOnce(&mut Doc)) {
        self.history.others = Some(vec![]);
        f(self);
        let theirs = self.history.others.take().unwrap_or_default();
        self.history.rebase(&theirs, carry)
    }
    /// Has new ids start from here: two people who work on one document start far from each other.
    pub fn start_ids(&mut self, at: u64) {
        self.next_serial = at
    }
    /// A node someone else made, nowhere yet.
    pub fn made(&mut self, kind: Kind, tag: Name, attrs: &[(Name, &str)], text: Option<&str>, on_lines: bool) -> Id {
        let mut n = Node::new(kind, tag);
        n.attrs = attrs.iter().map(|(name, v)| Attr { name: *name, value: self.share(v) }).collect();
        n.text = text.map(Into::into);
        n.on_lines = on_lines;
        let id = self.push_node(n);
        self.know(id);
        id
    }
    /// Whether the file gave its children a line each.
    pub fn is_on_lines(&self, id: Id) -> bool {
        self.nodes[id as usize].on_lines
    }
    /// What a node holds, on one line.
    pub fn inner_html(&self, id: Id) -> String {
        let mut out = String::new();
        for c in self.children(id) {
            self.write_flat(c, 0, true, &mut out)
        }
        out
    }
    /// Reads what `inner_html` wrote, blanks and all, at the end of a node that is nowhere.
    pub fn read_inner(&mut self, html: &str, id: Id) {
        self.read_nodes_as(html, id, true, true)
    }
}

impl crate::edit::History {
    fn rebase(&mut self, theirs: &[Op], carry: Carry) {
        let mut attrs: HashMap<(Id, Name), Vec<(&str, &str)>> = HashMap::new();
        let mut sheets: HashMap<usize, Vec<(&str, &str)>> = HashMap::new();
        let mut texts: HashMap<&str, Vec<(&str, &str)>> = HashMap::new();
        let mut pages = vec![];
        for op in theirs {
            match op {
                Op::Attr { node, name, old, new } => attrs.entry((*node, *name)).or_default().push((old.as_deref().unwrap_or(""), new.as_deref().unwrap_or(""))),
                Op::Sheet { at, old, new } => sheets.entry(*at).or_default().push((old, new)),
                Op::TextFile { name, old, new } => texts.entry(name).or_default().push((old, new)),
                Op::Pages { old, new } => pages.push((old, new)),
                _ => {}
            }
        }
        if attrs.is_empty() && sheets.is_empty() && texts.is_empty() && pages.is_empty() {
            return;
        }
        for op in self.all_ops() {
            match op {
                Op::Attr { node, name, old, new } => {
                    for (was, now) in attrs.get(&(*node, *name)).into_iter().flatten() {
                        if let Some((o, n)) = carry(Said::Attr(*name), was, now, old.as_deref().unwrap_or(""), new.as_deref().unwrap_or("")) {
                            let some = |v: String| (!v.is_empty()).then(|| v.into());
                            (*old, *new) = (some(o), some(n))
                        }
                    }
                }
                Op::Sheet { at, old, new } => {
                    for (was, now) in sheets.get(at).into_iter().flatten() {
                        if let Some((o, n)) = carry(Said::Sheet, was, now, old, new) {
                            (*old, *new) = (o.into(), n.into())
                        }
                    }
                }
                Op::TextFile { name, old, new } => {
                    for (was, now) in texts.get(name.as_str()).into_iter().flatten() {
                        if let Some((o, n)) = carry(Said::Text(name), was, now, old, new) {
                            (*old, *new) = (o.into(), n.into())
                        }
                    }
                }
                Op::Pages { old, new } => {
                    for (was, now) in &pages {
                        carry_pages(was, now, old, new)
                    }
                }
                _ => {}
            }
        }
    }
}

fn carry_pages(was: &[Page], now: &[Page], old: &mut Vec<Page>, new: &mut Vec<Page>) {
    let find = |all: &[Page], p: &Page| all.iter().position(|o| o.body == p.body);
    let order = |all: &[Page]| all.iter().map(|p| p.body).collect::<Vec<_>>();
    let is_same_order = order(old) == order(new);
    for p in was.iter().filter(|p| find(now, p).is_none()) {
        if let (Some(a), Some(b)) = (find(old, p), find(new, p)) {
            old.remove(a);
            new.remove(b);
        }
    }
    for p in now {
        match (find(was, p), find(old, p), find(new, p)) {
            (None, None, None) => {
                old.push(p.clone());
                new.push(p.clone())
            }
            (Some(w), Some(a), Some(b)) if was[w] != *p && old[a] == new[b] => (old[a], new[b]) = (p.clone(), p.clone()),
            _ => {}
        }
    }
    if is_same_order {
        for all in [old, new] {
            all.sort_by_key(|p| find(now, p).unwrap_or(usize::MAX))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{NONE, decls, set_decl};

    /// Styles by their declarations, the rest whole.
    fn carry(_: Said, was: &str, now: &str, old: &str, new: &str) -> Option<(String, String)> {
        let of = |s: &str, n: &str| decls(s).find(|d| d.0 == n).map_or(String::new(), |d| d.1.into());
        let (mut o, mut n) = (old.to_string(), new.to_string());
        for (name, _) in decls(was).chain(decls(now)) {
            if of(was, name) != of(now, name) && of(old, name) == of(new, name) {
                (o, n) = (set_decl(&o, name, &of(now, name)), set_decl(&n, name, &of(now, name)))
            }
        }
        Some((o, n))
    }
    fn doc() -> (Doc, Id, Id) {
        let mut d = Doc::new();
        d.add_page("Page 1");
        let body = d.pages[0].body;
        d.read_nodes("<div style=\"left: 1px\"><p>One</p><p>Two</p></div>", body);
        d.start_history();
        let a = d.children(body).next().unwrap();
        (d, body, a)
    }

    #[test]
    fn undo_leaves_what_others_did() {
        let (mut d, _, a) = doc();
        d.set_style(a, "left", "2px");
        d.others(carry, |d| d.set_style(a, "top", "9px"));
        d.undo();
        assert_eq!((d.style(a, "left"), d.style(a, "top")), ("1px", "9px"));
        d.others(carry, |d| d.set_style(a, "top", ""));
        d.redo();
        assert_eq!((d.style(a, "left"), d.style(a, "top")), ("2px", ""));
        assert!(!d.can_redo());
    }

    #[test]
    fn a_drag_goes_on_while_others_work() {
        let (mut d, _, a) = doc();
        d.begin("Move");
        d.set_style(a, "left", "5px");
        d.others(carry, |d| {
            d.set_style(a, "color", "red");
            let k = d.create("div");
            d.insert(k, a, NONE)
        });
        assert!(d.is_editing());
        d.set_style(a, "left", "6px");
        d.cancel();
        assert_eq!((d.style(a, "left"), d.style(a, "color"), d.children(a).count(), d.can_undo()), ("1px", "red", 3, false));
    }

    #[test]
    fn a_step_on_what_others_moved_or_took_does_what_it_can() {
        let (mut d, body, a) = doc();
        let [one, two] = d.children(a).collect::<Vec<_>>()[..] else { panic!() };
        d.remove(one);
        d.others(carry, |d| {
            d.move_to(two, body, a);
        });
        d.undo();
        assert_eq!((d.children(a).collect::<Vec<_>>(), d.children(body).collect::<Vec<_>>()), (vec![one], vec![two, a]));
        d.move_to(one, body, NONE);
        d.others(carry, |d| d.remove(one));
        d.undo();
        assert_eq!(d.children(a).collect::<Vec<_>>(), [one]);
        // What held it went into what it held.
        d.remove(one);
        d.others(carry, |d| {
            d.insert(one, body, NONE);
            d.move_to(a, one, NONE);
        });
        d.undo();
        assert_eq!(d.parent(one), Some(body));
    }

    #[test]
    fn undoing_a_page_keeps_the_pages_of_others() {
        let (mut d, ..) = doc();
        d.add_page("Mine");
        d.others(carry, |d| {
            d.add_page("Theirs");
            let mut all = d.pages().to_vec();
            all[0].name = "First".into();
            d.set_pages("Rename", all)
        });
        d.undo();
        assert_eq!(d.pages().iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["First", "Theirs"]);
        d.redo();
        assert_eq!(d.pages().len(), 3);
    }
}
