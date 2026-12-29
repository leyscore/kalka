// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A version as a `.kalka` file: its document, with the list of its components beside.
use super::{Asset, Info, Version, extract, is_id};
use kalka_files::{Added, Bad, Copier, Folder};
use serde_json::{Value, json};
use std::path::Path;

const LIST: &str = "library.json";

pub(super) fn info_text(i: &Info) -> String {
    let assets: Vec<Value> = i.assets.iter().map(|a| json!({ "key": a.key, "set": a.set, "name": a.name, "note": a.note, "source": a.source, "hash": a.hash })).collect();
    json!({ "version": 1, "library": i.library, "id": i.id, "previous": i.previous, "name": i.name, "about": i.about, "at": i.at, "assets": assets }).to_string()
}
fn read_info(text: &[u8]) -> Option<Info> {
    let v: Value = serde_json::from_slice(text).ok()?;
    let word = |v: &Value, k: &str| v.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    let one = |a: &Value| Asset { key: word(a, "key"), set: a["set"] == json!(true), name: word(a, "name"), note: word(a, "note"), source: word(a, "source"), hash: word(a, "hash") };
    let assets = v.get("assets").and_then(Value::as_array).into_iter().flatten().map(one).filter(|a| super::is_key(&a.key)).collect();
    // They name files here.
    Some(Info { library: word(&v, "library"), id: word(&v, "id"), previous: word(&v, "previous"), name: word(&v, "name"), about: word(&v, "about"), at: v.get("at").and_then(Value::as_u64).unwrap_or(0), assets })
        .filter(|i| is_id(&i.library) && is_id(&i.id))
}

/// Writes a version in a file whose name ends with `.kalka`.
pub fn write(v: &Version, to: &Path) -> Result<(), Bad> {
    let mut added: Added = v.pictures.clone();
    added.insert(LIST.into(), info_text(&v.info).into_bytes().into());
    Folder::default().save_as(&Copier::default().copy(&v.doc), &added, to).map(|_| ())
}
/// What the file of a version says of itself, its document left aside.
pub(super) fn info(path: &Path) -> Option<Info> {
    let text = Folder::look(path).ok()?.read(LIST)?;
    read_info(&text)
}
/// Reads a version. Any other file is refused.
pub fn read(path: &Path) -> Result<Version, Bad> {
    let (doc, f) = kalka_files::open(path)?;
    let info = f.read(LIST).and_then(|b| read_info(&b)).ok_or_else(|| Bad("This file is not a Kalka library.".into()))?;
    let pictures = extract::files(&doc).into_iter().filter_map(|p| Some((p.clone(), f.read(&p)?.into()))).collect();
    Ok(Version { info, doc, pictures })
}
/// Reads one that came as bytes, as the library that comes with the app does.
pub fn read_bytes(bytes: &[u8]) -> Result<Version, Bad> {
    let (doc, _, mut files) = kalka_files::from_bytes("library", bytes)?;
    let info = files.remove(LIST).and_then(|b| read_info(&b)).ok_or_else(|| Bad("This file is not a Kalka library.".into()))?;
    let shown = extract::files(&doc);
    files.retain(|f, _| shown.contains(f));
    Ok(Version { info, doc, pictures: files })
}
