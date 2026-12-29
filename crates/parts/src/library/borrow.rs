// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Components a document takes from libraries.
use super::extract::bring;
use super::{KEYS, Version};
use crate::styles::{LIBRARY_PAGE, hidden_page};
use crate::tree::{component_of, instance_around, instances, is_component, is_instance, is_set, kalka_id, set_of};
use crate::variant::{variant_like, variant_values};
use crate::{default_variant, step};
use kalka_doc::{Doc, Id};
use kalka_style::props;
use serde_json::{Value, json};

pub(super) const SOURCE: &str = "librarySource";

/// Where a borrowed component comes from.
#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Origin {
    pub library: String,
    pub version: String,
    pub key: String,
}
/// Said by the set for its variants.
pub fn origin(d: &Doc, component: Id) -> Option<Origin> {
    let v = set_of(d, component).into_iter().chain([component]).find_map(|i| props::member(d, i, SOURCE))?;
    let id = v.get("identity")?;
    let word = |k: &str| id.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    Some(Origin { library: word("libraryId"), version: word("revisionId"), key: word("assetKey") }).filter(|o| !o.library.is_empty())
}

pub(super) fn library_page(d: &Doc) -> Option<Id> {
    d.pages().iter().find(|p| p.internal && p.name == LIBRARY_PAGE).map(|p| p.body)
}
/// The same page, made when there is none.
pub(super) fn shelf_page(d: &mut Doc) -> Id {
    library_page(d).unwrap_or_else(|| hidden_page(d, LIBRARY_PAGE, "pages/kalka-library-definitions.html"))
}
/// The components and sets of libraries that a document has.
pub fn borrowed(d: &Doc) -> Vec<(Id, Origin)> {
    library_page(d).into_iter().flat_map(|p| d.layers(p)).filter(|i| is_component(d, *i) || is_set(d, *i)).filter_map(|i| Some((i, origin(d, i)?))).collect()
}

/// Brings a component of a version into a document, on its hidden page, once. The pictures it shows are
/// the caller's to add to the document's files. `None` for a key the version does not have.
pub fn borrow(d: &mut Doc, v: &Version, key: &str) -> Option<Id> {
    let from = Origin { library: v.info.library.clone(), version: v.info.id.clone(), key: key.into() };
    if let Some((id, _)) = borrowed(d).into_iter().find(|b| b.1 == from) {
        return Some(id);
    }
    let root = v.doc.by_kalka_id(&v.info.asset(key)?.source).filter(|r| is_component(&v.doc, *r) || is_set(&v.doc, *r))?;
    step(d, "Add library component", |d| {
        let page = shelf_page(d);
        let used = super::extract::with_used(&v.doc, &[root]);
        let all = bring(d, &v.doc, root, page);
        for (new, old) in all.iter().zip(used) {
            let source = kalka_id(&v.doc, old);
            // One brought along goes by the id it has there: asked for by its key, it comes by itself.
            let key = if *new == all[0] { key.to_string() } else { format!("{key}/{source}") };
            let source = json!({ "identity": { "assetKey": key, "libraryId": from.library, "revisionId": from.version }, "readOnly": true, "sourceNodeId": source });
            props::set(d, *new, KEYS.map(|k| (k, None)).into_iter().chain([(SOURCE, Some(source))]))
        }
        super::extract::bring_faces(d, &v.doc);
        all.first().copied()
    })
}

/// Where the components of libraries are used, by where they come from.
#[derive(Clone, Debug, PartialEq)]
pub struct Borrowed {
    pub from: Origin,
    /// Not those that are part of another instance.
    pub instances: Vec<Id>,
}
pub fn borrowed_uses(d: &Doc) -> Vec<Borrowed> {
    let mut out: Vec<Borrowed> = vec![];
    for i in d.pages().iter().filter(|p| !p.internal).flat_map(|p| d.walk(p.body)).filter(|i| is_instance(d, *i)) {
        // One that an instance holds follows that instance, but for what a slot was given.
        if instance_around(d, i).is_some() {
            continue;
        }
        let Some(from) = component_of(d, i).and_then(|c| origin(d, c)) else { continue };
        match out.iter_mut().find(|b| b.from == from) {
            Some(b) => b.instances.push(i),
            None => out.push(Borrowed { from, instances: vec![i] }),
        }
    }
    out
}

/// The variant of a set most like a component of another: the one with the same values, else its default.
fn same_variant(d: &Doc, of: Id, set: Id) -> Option<Id> {
    let mut at = default_variant(d, set)?;
    if is_set(d, set) {
        for (name, value) in variant_values(d, of) {
            at = variant_like(d, at, &name, &value).unwrap_or(at)
        }
    }
    Some(at)
}

/// Whether a set lacks the variant an instance shows, so that its default one takes over.
pub fn lacks_variant(d: &Doc, instance: Id, set: Id) -> bool {
    let Some(of) = component_of(d, instance).filter(|_| is_set(d, set)) else { return false };
    let there = same_variant(d, of, set).map(|c| variant_values(d, c)).unwrap_or_default();
    variant_values(d, of).iter().any(|(n, v)| there.get(n) != Some(v))
}

/// Has instances show a component, or the variant of a set that is like the one they show. Gives how
/// many did.
pub fn move_instances(d: &mut Doc, instances: &[Id], to: Id) -> usize {
    step(d, "Update instances", |d| {
        let mut n = 0;
        for i in instances {
            let like = component_of(d, *i).and_then(|c| same_variant(d, c, to));
            n += usize::from(like.is_some_and(|c| crate::swap(d, *i, c)))
        }
        n
    })
}

/// Brings the instances of a library's components to a version, as one step; only those of some keys,
/// if any are given. Gives how many moved. A component the version has no more stays as it is.
pub fn update(d: &mut Doc, v: &Version, keys: &[&str]) -> usize {
    let old: Vec<Borrowed> = borrowed_uses(d).into_iter().filter(|b| b.from.library == v.info.library && b.from.version != v.info.id && (keys.is_empty() || keys.contains(&&*b.from.key))).collect();
    step(d, "Update library components", |d| {
        let mut n = 0;
        for b in old {
            if let Some(to) = borrow(d, v, &b.from.key) {
                n += move_instances(d, &b.instances, to)
            }
        }
        tidy(d);
        n
    })
}

/// Takes out the borrowed components that nothing shows any more.
pub fn tidy(d: &mut Doc) {
    step(d, "Tidy libraries", |d| {
        loop {
            // One shown by another goes after it.
            let shown = |d: &Doc, top: Id| std::iter::once(top).chain(crate::variants(d, top)).any(|c| !instances(d, c).is_empty());
            let gone: Vec<Id> = borrowed(d).into_iter().map(|b| b.0).filter(|c| !shown(d, *c)).collect();
            if gone.is_empty() {
                break;
            }
            for c in gone {
                d.remove(c)
            }
        }
    })
}
