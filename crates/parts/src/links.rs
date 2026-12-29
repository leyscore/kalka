// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Which layers copy which, followed as the document changes: nothing here reads all layers again.
use crate::fields::STANDS_FOR;
use crate::overrides::overrides;
use crate::tree::{is_component, is_instance, link};
use kalka_doc::{Change, Cursor, Doc, Id, name};
use std::collections::{BTreeSet, HashMap};
use std::sync::Arc;

/// The `data-kalka-id` of a layer.
type Name = Arc<str>;

#[derive(Default)]
pub struct Links {
    at: Cursor,
    ready: bool,
    /// The id each copy names.
    of: HashMap<Id, Name>,
    /// The copies that name an id.
    copies: HashMap<Name, Vec<Id>>,
    /// For an instance whose inner instances were swapped, what each still stands for.
    swaps: HashMap<Id, Vec<(Name, Name)>>,
    /// The other way: the ids of the swapped instances that stand for a layer, and the instance they
    /// are in.
    stand_ins: HashMap<Name, Vec<(Name, Id)>>,
    components: BTreeSet<Id>,
    /// Those that code draws.
    coded: BTreeSet<Id>,
}

impl Links {
    /// Catches up with the document.
    pub fn follow(&mut self, d: &Doc) {
        let changes = d.changes_since(self.at);
        if !self.ready || changes.contains(&Change::All) {
            *self = Links { ready: true, ..Links::default() };
            for id in 0..d.len() as Id {
                self.read(d, id)
            }
        } else {
            for c in changes {
                match *c {
                    Change::Attr(id, name::KALKA_PROPS | name::KALKA_TYPE) => self.read(d, id),
                    // New layers say nothing before they are in a page.
                    Change::Inserted { node, .. } => self.read_all(d, node),
                    _ => {}
                }
            }
        }
        self.at = d.cursor()
    }
    pub(crate) fn read_all(&mut self, d: &Doc, top: Id) {
        for id in d.walk(top) {
            self.read(d, id)
        }
    }
    pub(crate) fn read(&mut self, d: &Doc, id: Id) {
        if is_component(d, id) { self.components.insert(id) } else { self.components.remove(&id) };
        if crate::code::is_coded(d, id) { self.coded.insert(id) } else { self.coded.remove(&id) };
        let now = link(d, id);
        if self.of.get(&id).map(|s| &**s) != now.as_deref() {
            if let Some(old) = self.of.remove(&id) {
                forget(&mut self.copies, &old, &id)
            }
            if let Some(now) = now {
                let now: Arc<str> = now.into();
                self.of.insert(id, now.clone());
                self.copies.entry(now).or_default().push(id)
            }
        }
        if d.attr(id, name::KALKA_PROPS).contains(STANDS_FOR) || self.swaps.contains_key(&id) {
            for (node, source) in self.swaps.remove(&id).unwrap_or_default() {
                forget(&mut self.stand_ins, &source, &(node, id))
            }
            let all: Vec<(Name, Name)> = overrides(d, id).into_iter().filter(|o| o.field == STANDS_FOR).filter_map(|o| Some((o.node.into(), o.value.as_str()?.into()))).collect();
            for (node, source) in &all {
                self.stand_ins.entry(source.clone()).or_default().push((node.clone(), id))
            }
            if !all.is_empty() {
                self.swaps.insert(id, all);
            }
        }
    }
    /// The document was followed by hand until now.
    pub(crate) fn is_at(&mut self, d: &Doc) {
        self.at = d.cursor()
    }

    /// Whether nothing copies anything.
    pub fn is_empty(&self) -> bool {
        self.of.is_empty()
    }
    pub(crate) fn any_coded(&self) -> bool {
        !self.coded.is_empty()
    }
    pub(crate) fn is_copy(&self, id: Id) -> bool {
        self.of.contains_key(&id)
    }
    /// The layers of the pages that copy the one with this id.
    pub fn copies(&self, d: &Doc, of: &str) -> Vec<Id> {
        self.copies.get(of).into_iter().flatten().copied().filter(|i| d.page_of(*i).is_some()).collect()
    }
    /// The instances that show another component in place of a layer.
    pub(crate) fn stand_ins(&self, d: &Doc, of: &str) -> Vec<Id> {
        self.stand_ins.get(of).into_iter().flatten().filter_map(|(k, i)| d.by_kalka_id(k).filter(|k| d.is_inside(*k, *i))).collect()
    }
    /// The instances of a component, copies of copies left out.
    pub fn instances(&self, d: &Doc, component: Id) -> Vec<Id> {
        self.copies(d, d.attr(component, name::KALKA_ID)).into_iter().filter(|i| is_instance(d, *i)).collect()
    }
    /// The components on pages, in the order they were made.
    pub fn components<'a>(&'a self, d: &'a Doc) -> impl Iterator<Item = Id> + 'a {
        self.components.iter().copied().filter(|i| d.page_of(*i).is_some())
    }
}

fn forget<T: PartialEq>(map: &mut HashMap<Arc<str>, Vec<T>>, key: &Arc<str>, one: &T) {
    if let Some(all) = map.get_mut(key) {
        if let Some(i) = all.iter().position(|x| x == one) {
            all.swap_remove(i);
        }
        if all.is_empty() {
            map.remove(key);
        }
    }
}
