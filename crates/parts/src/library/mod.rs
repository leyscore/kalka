// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Libraries: components published from a document, in versions that never change.
//!
//! A [`Version`] holds a document of its own, whose one page is hidden, and lists what is on it. A
//! component a document takes from a library is a copy on a hidden page, one for each version, so that
//! nothing moves in a design until the person asks for the new version.
mod borrow;
mod extract;
mod file;
mod shelf;
mod travel;

pub use borrow::{Borrowed, Origin, borrow, borrowed, borrowed_uses, lacks_variant, move_instances, origin, tidy, update};
pub use file::{read, read_bytes, write};
pub use shelf::Shelf;
pub use travel::{Arrived, Luggage, pack};

use crate::tree::{is_set, kalka_id, own_components, word};
use extract::{bring, extract, hash_of};
pub use extract::{pictures, relink};
use kalka_doc::{Doc, Id};
use kalka_files::{Added, LIBRARIES, ROOT_PROPS};
use kalka_style::props;
use serde_json::{Value, json};
use std::collections::HashSet;

/// What a component says of itself, for who looks for it.
use crate::tree::NOTE;
/// What a component is called in every version of its library. The first is ours to write.
const KEYS: [&str; 3] = ["componentKey", "sourceLibraryKey", "publishId"];

/// A component as a version lists it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Asset {
    pub key: String,
    /// Whether it is a set of variants.
    pub set: bool,
    pub name: String,
    pub note: String,
    /// The id of its layer in the version's document.
    pub source: String,
    /// Stands for all it looks like, but its name and its note.
    pub hash: String,
}

/// What a version says of itself.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Info {
    pub library: String,
    pub id: String,
    /// The version before, `""` for the first.
    pub previous: String,
    pub name: String,
    pub about: String,
    /// When, in seconds since 1970.
    pub at: u64,
    pub assets: Vec<Asset>,
}
impl Info {
    pub fn asset(&self, key: &str) -> Option<&Asset> {
        self.assets.iter().find(|a| a.key == key)
    }
}

pub struct Version {
    pub info: Info,
    pub doc: Doc,
    /// The pictures it shows, by the files its document names.
    pub pictures: Added,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum What {
    Added,
    Modified,
    Renamed,
    Removed,
}
#[derive(Clone, Debug, PartialEq)]
pub struct Changed {
    pub what: What,
    pub asset: Asset,
}

/// From one version to another: what is new and what changed, then what is gone.
pub fn changes(before: &[Asset], after: &[Asset]) -> Vec<Changed> {
    let find = |all: &[Asset], key: &str| all.iter().position(|a| a.key == key);
    let now = after.iter().filter_map(|a| {
        let what = match find(before, &a.key).map(|i| &before[i]) {
            None => What::Added,
            Some(b) if b.hash != a.hash => What::Modified,
            Some(b) if (&b.name, &b.note) != (&a.name, &a.note) => What::Renamed,
            Some(_) => return None,
        };
        Some(Changed { what, asset: a.clone() })
    });
    let gone = before.iter().filter(|b| find(after, &b.key).is_none()).map(|b| Changed { what: What::Removed, asset: b.clone() });
    now.chain(gone).collect()
}

/// What a document would publish: its own components and sets, page after page. A name that starts with
/// a dot holds one back.
pub fn publishable(d: &Doc) -> Vec<Id> {
    own_components(d).into_iter().filter(|c| !d.layer_name(*c).starts_with(['.', '_'])).collect()
}

/// The key of a component, `""` when it has none yet.
pub fn key_of(d: &Doc, component: Id) -> String {
    KEYS.iter().find_map(|k| word(d, component, k).filter(|k| is_key(k))).map(|k| k.into_owned()).unwrap_or_default()
}
fn is_key(s: &str) -> bool {
    s.len() <= 256 && s.starts_with(|c: char| c.is_ascii_alphanumeric()) && s.bytes().all(|c| c.is_ascii_alphanumeric() || b"._:/-".contains(&c))
}
/// Libraries and versions are named by files too.
pub fn is_id(s: &str) -> bool {
    s.len() <= 128 && is_key(s) && !s.contains(['/', ':'])
}

/// The key each component goes by: its own, or a new one made from its name. Of two with the same, as a
/// copy has, the first keeps it.
fn keys(d: &Doc, all: &[Id], since: Option<&Info>) -> Vec<String> {
    let mut taken = HashSet::new();
    let mut out: Vec<String> = all.iter().map(|c| Some(key_of(d, *c)).filter(|k| taken.insert(k.clone())).unwrap_or_default()).collect();
    taken.extend(since.into_iter().flat_map(|i| &i.assets).map(|a| a.key.clone()));
    for (c, key) in all.iter().zip(&mut out).filter(|p| p.1.is_empty()) {
        // One published before whose key an undo took away.
        if let Some(a) = since.and_then(|i| i.assets.iter().find(|a| a.source == kalka_id(d, *c)))
            && all.iter().all(|o| key_of(d, *o) != a.key)
        {
            key.clone_from(&a.key);
            continue;
        }
        let slug = crate::variables::slug(d.layer_name(*c).trim());
        let stem: String = slug.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').take(200).collect();
        let stem = Some(stem.trim_matches('-')).filter(|s| !s.is_empty()).unwrap_or("component");
        *key = std::iter::once(stem.to_string()).chain((2..).map(|n| format!("{stem}-{n}"))).find(|k| !taken.contains(k)).expect("numbers go on");
        taken.insert(key.clone());
    }
    out
}

/// The components of a document as a version would list them, and the document it would hold.
fn listed(d: &Doc, since: Option<&Info>) -> (Vec<Asset>, Doc, Vec<Id>) {
    let roots = publishable(d);
    let keys = keys(d, &roots, since);
    let doc = extract(d, &roots);
    let one = |(root, key): (&Id, String)| {
        let source = kalka_id(d, *root).to_string();
        let hash = doc.by_kalka_id(&source).map(|r| hash_of(&doc, r)).unwrap_or_default();
        Asset { key, set: is_set(d, *root), name: d.layer_name(*root), note: word(d, *root, NOTE).unwrap_or_default().trim().into(), source, hash }
    };
    let assets = roots.iter().zip(keys).map(one).collect();
    (assets, doc, roots)
}

/// What a document would change to a version of its library.
pub fn changes_in(d: &Doc, since: Option<&Info>) -> Vec<Changed> {
    changes(since.map_or(&[], |i| &i.assets), &listed(d, since).0)
}

/// What a version says beside its components.
#[derive(Clone, Debug, Default)]
pub struct Release<'a> {
    pub library: &'a str,
    pub name: &'a str,
    pub about: &'a str,
    pub at: u64,
}

/// Makes a version with the components whose keys are in `picked`; the others stay as `before` has them.
/// `picture` gives the document's files. `None` when it would say nothing new.
pub fn publish(d: &mut Doc, of: Release, picked: &[&str], before: Option<&Version>, picture: &dyn Fn(&str) -> Option<Vec<u8>>) -> Option<Version> {
    let (mut assets, _, roots) = listed(d, before.map(|b| &b.info));
    let mut n = 0;
    let is_picked: Vec<bool> = assets.iter().map(|a| picked.contains(&&*a.key)).collect();
    let roots: Vec<Id> = roots.into_iter().filter(|_| (is_picked[n], n += 1).0).collect();
    assets.retain(|a| picked.contains(&&*a.key));
    // Its keys are how the next version knows them.
    crate::step(d, "Publish library", |d| {
        for (c, a) in roots.iter().zip(&assets) {
            if key_of(d, *c) != a.key {
                props::set(d, *c, [(KEYS[0], Some(a.key.clone().into()))])
            }
        }
    });
    let mut doc = extract(d, &roots);
    let page = doc.pages()[0].body;
    let mut pics = Added::new();
    if let Some(b) = before {
        for a in b.info.assets.iter().filter(|a| !picked.contains(&&*a.key)) {
            let Some(root) = b.doc.by_kalka_id(&a.source) else { continue };
            let Some(kept) = bring(&mut doc, &b.doc, root, page).first().copied() else { continue };
            assets.push(Asset { source: kalka_id(&doc, kept).into(), ..a.clone() })
        }
        if changes(&b.info.assets, &assets).is_empty() {
            return None;
        }
    }
    if assets.is_empty() && before.is_none() {
        return None;
    }
    for file in extract::files(&doc) {
        // The document's own first: a picture is named after what is in it.
        if let Some(b) = picture(&file).map(Into::into).or_else(|| before.and_then(|b| b.pictures.get(&file).cloned())) {
            pics.insert(file, b);
        }
    }
    doc.start_history();
    let mut info = Info { library: of.library.into(), id: String::new(), previous: before.map(|b| b.info.id.clone()).unwrap_or_default(), name: of.name.trim().into(), about: of.about.trim().into(), at: of.at, assets };
    info.id = kalka_files::sha1_hex(file::info_text(&info).as_bytes());
    Some(Version { info, doc, pictures: pics })
}

/// A version of a library made elsewhere, from a document that shows its components. It keeps the ids it had, for the
/// documents that name it. `None` when nothing it lists is there, or when its names could not be kept.
pub fn adopt(d: &Doc, info: Info, files: &Added) -> Option<Version> {
    let roots: Vec<Id> = info.assets.iter().filter(|a| is_key(&a.key)).filter_map(|a| d.by_kalka_id(&a.source)).collect();
    if roots.is_empty() || !is_id(&info.library) || !is_id(&info.id) {
        return None;
    }
    let doc = extract(d, &roots);
    let assets = info.assets.iter().filter_map(|a| Some(Asset { hash: hash_of(&doc, doc.by_kalka_id(&a.source)?), ..a.clone() })).filter(|a| is_key(&a.key)).collect();
    let shown = extract::files(&doc);
    let pictures = files.iter().filter(|f| shown.contains(f.0)).map(|(k, v)| (k.clone(), v.clone())).collect();
    Some(Version { info: Info { assets, ..info }, doc, pictures })
}

// ---- what the document says of libraries

/// A library a document takes components from.
#[derive(Clone, Debug, PartialEq)]
pub struct Use {
    pub library: String,
    pub version: String,
    /// Whether its components are offered.
    pub on: bool,
}
/// The official app writes a map as a list of pairs.
pub fn used(d: &Doc) -> Vec<Use> {
    let v: Value = serde_json::from_str(&d.text_file(LIBRARIES)).unwrap_or_default();
    let word = |v: &Value, k: &str| v.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    let one = |v: &Value| Some(Use { library: word(v.get(1)?, "libraryId"), version: word(v.get(1)?, "revisionId"), on: v[1]["enabled"] == json!(true) });
    v.get("$map").and_then(Value::as_array).into_iter().flatten().filter_map(one).filter(|u| !u.library.is_empty()).collect()
}
/// Has a document take components from a version of a library, or offer them no more.
pub fn use_library(d: &mut Doc, library: &str, version: &str, on: bool) {
    let mut all = used(d);
    let new = Use { library: library.into(), version: version.into(), on };
    match all.iter_mut().find(|u| u.library == library) {
        Some(u) => *u = new,
        None => all.push(new),
    }
    let pairs: Vec<Value> = all.iter().map(|u| json!([u.library, { "enabled": u.on, "libraryId": u.library, "revisionId": u.version }])).collect();
    crate::step(d, "Libraries", |d| d.set_text_file(LIBRARIES, &json!({ "$map": pairs }).to_string()))
}

/// The library a document publishes, and its last version.
#[derive(Clone, Debug, PartialEq)]
pub struct Publication {
    pub library: String,
    pub version: String,
    pub name: String,
}
const PUBLICATION: &str = "sourceLibraryPublication";
fn is_publication(v: &Value) -> bool {
    v["pluginId"] == json!("kalka") && v["key"] == json!(PUBLICATION)
}
pub fn publication(d: &Doc) -> Option<Publication> {
    let root: Value = serde_json::from_str(&d.text_file(ROOT_PROPS)).ok()?;
    let said = root.get("pluginData")?.as_array()?.iter().find(|v| is_publication(v))?.get("value")?.as_str()?;
    let v: Value = serde_json::from_str(said).ok()?;
    let word = |k: &str| v.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    Some(Publication { library: word("libraryId"), version: word("revisionId"), name: word("name") }).filter(|p| is_id(&p.library))
}
/// Not a step of undo: the version is out, and the next one follows it.
pub fn set_publication(d: &mut Doc, p: &Publication) {
    let mut root: props::Members = serde_json::from_str(&d.text_file(ROOT_PROPS)).unwrap_or_default();
    let mut all = match root.remove("pluginData") {
        Some(Value::Array(a)) => a,
        _ => vec![],
    };
    all.retain(|v| !is_publication(v));
    let value = json!({ "libraryId": p.library, "revisionId": p.version, "name": p.name, "catalogSource": "local" }).to_string();
    all.push(json!({ "pluginId": "kalka", "key": PUBLICATION, "value": value }));
    root.insert("pluginData".into(), all.into());
    d.read_text_file(ROOT_PROPS, &Value::Object(root).to_string());
    d.mark_unsaved()
}
/// A name for a library nothing has.
pub fn new_library_id() -> String {
    crate::styles::unique()
}
