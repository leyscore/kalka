// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The document as it was when the open step began, for who has to tell what the step changed from what
//! was so before. Only what the step touched is kept: the rest is read where it still is.
use crate::edit::Op;
use crate::model::{Doc, Id, NONE};
use crate::name::Name;
use std::collections::HashMap;
use std::sync::Arc;

#[derive(Default)]
pub struct Before {
    kids: HashMap<Id, Vec<Id>>,
    parents: HashMap<Id, Id>,
    attrs: HashMap<Id, HashMap<Name, Option<Arc<str>>>>,
    texts: HashMap<Id, Arc<str>>,
    tags: HashMap<Id, Name>,
}

impl Doc {
    /// Costs what the step did.
    pub fn before(&self) -> Before {
        let mut b = Before::default();
        for op in self.history.open.iter().flat_map(|s| s.ops.iter().rev()) {
            match op {
                Op::Attr { node, name, old, .. } => drop(b.attrs.entry(*node).or_default().insert(*name, old.clone())),
                Op::Text { node, old, .. } => drop(b.texts.insert(*node, old.clone())),
                Op::Tag { node, old, .. } => drop(b.tags.insert(*node, *old)),
                Op::Insert { node, parent, .. } => {
                    let kids = b.kids.entry(*parent).or_insert_with(|| self.children(*parent).collect());
                    if let Some(i) = kids.iter().rposition(|k| k == node) {
                        kids.remove(i);
                    }
                    b.parents.insert(*node, NONE);
                }
                Op::Remove { node, parent, before } => {
                    let kids = b.kids.entry(*parent).or_insert_with(|| self.children(*parent).collect());
                    let at = kids.iter().rposition(|k| k == before).unwrap_or(kids.len());
                    kids.insert(at, *node);
                    b.parents.insert(*node, *parent);
                }
                _ => {}
            }
        }
        b
    }
}

/// With nothing in it, it is the document as it is.
impl Before {
    pub fn children(&self, d: &Doc, id: Id) -> Vec<Id> {
        self.kids.get(&id).cloned().unwrap_or_else(|| d.children(id).collect())
    }
    pub fn parent(&self, d: &Doc, id: Id) -> Option<Id> {
        self.parents.get(&id).map_or_else(|| d.parent(id), |p| Some(*p).filter(|p| *p != NONE))
    }
    pub fn is_inside(&self, d: &Doc, id: Id, above: Id) -> bool {
        std::iter::successors(Some(id), |i| self.parent(d, *i)).any(|i| i == above)
    }
    pub fn text<'a>(&'a self, d: &'a Doc, id: Id) -> &'a str {
        self.texts.get(&id).map_or_else(|| d.node(id).text(), |t| t)
    }
    pub fn tag(&self, d: &Doc, id: Id) -> Name {
        self.tags.get(&id).copied().unwrap_or_else(|| d.node(id).tag_name())
    }
    /// In the order of their names.
    pub fn attrs<'a>(&'a self, d: &'a Doc, id: Id) -> Vec<(Name, &'a str)> {
        let was = self.attrs.get(&id);
        let mut out: Vec<(Name, &str)> = d.node(id).attrs().iter().filter(|a| was.is_none_or(|w| !w.contains_key(&a.name))).map(|a| (a.name, &*a.value)).collect();
        out.extend(was.into_iter().flatten().filter_map(|(n, v)| Some((*n, &**v.as_ref()?))));
        out.sort_by_key(|a| a.0.text());
        out
    }
}
