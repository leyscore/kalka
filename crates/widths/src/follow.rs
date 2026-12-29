// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! At the end of a step: which groups it touched, and what of it goes to their other widths.
use crate::layers::Group;
use crate::{SOURCE, first_screen, pass, screens};
use kalka_doc::{Before, Change, Cursor, Did, Doc, Follower, Id, name};
use std::collections::{HashMap, HashSet};

#[derive(Default)]
pub struct Keeper {
    at: Cursor,
    /// Whether some layer names one at another width. Until then there is nothing to do.
    any: bool,
}

impl Follower for Keeper {
    fn follow(&mut self, d: &mut Doc) {
        if !self.any {
            let names = |id: Id| d.attr(id, name::KALKA_PROPS).contains(SOURCE);
            let tops = |d: &Doc| d.pages().iter().any(|p| d.layers(p.body).any(names));
            self.any = d.changes_since(self.at).iter().any(|c| match *c {
                Change::Attr(id, name::KALKA_PROPS) | Change::Inserted { node: id, .. } => names(id),
                Change::All => tops(d),
                _ => false,
            });
            self.at = d.cursor()
        }
        if self.any {
            follow(d)
        }
    }
}

fn follow(d: &mut Doc) {
    // The group each touched artboard is in, `None` when it is in none.
    let mut of: HashMap<Id, Option<Id>> = HashMap::new();
    let mut groups: Vec<(Id, Vec<Did>)> = vec![];
    for x in d.did(|_| true) {
        let at = match x {
            Did::Attr { node, .. } | Did::Text(node) | Did::Tag(node) => node,
            Did::Inserted { parent, .. } | Did::Removed { parent, .. } => parent,
        };
        let Some(top) = d.artboard_of(at) else { continue };
        let first = *of.entry(top).or_insert_with(|| first_screen(d, top).filter(|f| screens(d, *f).len() > 1));
        let Some(first) = first else { continue };
        match groups.iter_mut().find(|g| g.0 == first) {
            Some(g) => g.1.push(x),
            None => groups.push((first, vec![x])),
        }
    }
    if groups.is_empty() {
        return;
    }
    let before = d.before();
    for (first, did) in groups {
        let mut g = Group::new(d, first, &before);
        g.settle_arrivals(d, &did, &before);
        g.instances(d, &did);
        looks(d, &g, &did, &before);
        if did.iter().any(|x| matches!(x, Did::Inserted { .. } | Did::Removed { .. })) {
            g.same_layers(d, &did)
        }
    }
}

fn looks(d: &mut Doc, g: &Group, did: &[Did], before: &Before) {
    // Words and drawings first, whole: their pieces are then the same already.
    let mut seen = HashSet::new();
    for x in did {
        let at = match *x {
            Did::Attr { node, .. } | Did::Text(node) | Did::Tag(node) => d.parent(node),
            Did::Inserted { parent, .. } | Did::Removed { parent, .. } => Some(parent),
        };
        let at = at.and_then(|a| pass::value_around(d, a));
        if let Some(at) = at.filter(|a| seen.insert(*a)) {
            let was = pass::inside(d, before, at);
            let mut from = at;
            while let Some(to) = g.narrower(d, from) {
                let now = pass::inside(d, &Before::default(), from);
                if now == was || !pass::is_value(d, to) || pass::inside(d, &Before::default(), to) != was {
                    break;
                }
                pass::refill(d, from, to);
                from = to
            }
        }
    }
    for x in did {
        match x {
            Did::Attr { node, name, old, new } => {
                let (mut from, mut old, mut new) = (*node, old.as_deref().map(String::from), new.as_deref().map(String::from));
                while let Some(to) = g.narrower(d, from).filter(|_| old != new) {
                    let was = d.node(to).attr(*name).map(String::from);
                    pass::attr(d, to, *name, old.as_deref(), new.as_deref());
                    // A drawing that was the same took all of it already.
                    let took = was == new && !d.has_attr(to, name::KALKA_ID);
                    (from, old, new) = (to, if took { old } else { was }, d.node(to).attr(*name).map(String::from))
                }
            }
            Did::Tag(node) => {
                let (mut from, was) = (*node, before.tag(d, *node));
                while let Some(to) = g.narrower(d, from).filter(|t| d.node(*t).tag_name() == was) {
                    let tag = d.node(from).tag();
                    d.set_tag(to, tag);
                    from = to
                }
            }
            _ => {}
        }
    }
}
