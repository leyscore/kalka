// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Opens and writes `.fig` files. What Figma's records say comes out as a Kalka document's files: a page of HTML
//! each, stylesheets, pictures. `kiwi` reads the bytes, `record` the layers they make, and the others
//! turn each part of a layer into CSS. `write` goes the other way, from the layers as the engine lays them out.
mod boxes;
mod brush;
mod copied;
mod css;
mod html;
mod instance;
mod kiwi;
mod library;
mod page;
mod paint;
mod prototype;
mod record;
mod shape;
mod text;
mod variables;
mod video;
mod write;

#[cfg(test)]
mod tests;

pub use copied::{Clip, Copied, copied, is_copied};
pub use write::{read_scene, write};

use kalka_doc::Doc;
use kalka_files::{Added, Bad, Folder, Index, asset_path, from_files, is_zip, sha1_hex};
use kiwi::key;
use record::Fig;
use serde_json::{Value, json};
use std::io::Cursor;

const CANVAS: &str = "canvas.fig";
/// The document as Kalka itself writes it, kept beside Figma's records: what Figma has no words for comes
/// back as it was. The list has the SHA-1 of the records it was written with.
const OWN: &str = "kalka/folder/";
const OWN_LIST: &str = "kalka/folder.json";

/// Whether bytes look like a `.fig`: an archive, or the bare canvas of old files.
pub fn is_fig(b: &[u8]) -> bool {
    is_zip(b) || kiwi::is_kiwi(b)
}

/// Opens a file as a new document, not saved anywhere yet.
pub fn read(name: &str, b: &[u8]) -> Result<(Doc, Folder, Added), Bad> {
    if !is_zip(b) {
        return from_files(name, read_records(b, Added::new(), Default::default(), &mut false)?);
    }
    let mut r = Cursor::new(b);
    let mut archive = Index::open(&mut r)?;
    archive.enter(CANVAS);
    let mut get = |file: &str| archive.read(&mut r, file);
    let Some(canvas) = get(CANVAS) else { return Err(Bad("This file holds no Figma canvas.".into())) };
    let named = |top: &str| archive.names().filter_map(|n| n.strip_prefix(top)).filter(|n| !n.is_empty()).map(String::from).collect::<Vec<_>>();
    if let Some(doc) = own_files(&canvas, &named(OWN), &mut get).and_then(|f| from_files(name, f).ok()) {
        return Ok(doc);
    }
    let (mut files, mut images) = (Added::new(), std::collections::HashMap::new());
    for x in named("images/") {
        if let Some(b) = get(&format!("images/{x}")).filter(|b| !b.is_empty()) {
            let path = asset_path(&b);
            files.insert(path.clone(), b.into());
            images.insert(x, path);
        }
    }
    for x in named("kalka/fonts/") {
        if let Some(b) = get(&format!("kalka/fonts/{x}")) {
            files.insert(format!("fonts/{x}"), b.into());
        }
    }
    from_files(name, read_records(&canvas, files, images, &mut false)?)
}

/// The document's own files, if the records are still those they were written with: once Figma or another
/// app changed them, they are what counts.
fn own_files(canvas: &[u8], names: &[String], get: &mut dyn FnMut(&str) -> Option<Vec<u8>>) -> Option<Added> {
    let list: Value = serde_json::from_slice(&get(OWN_LIST)?).ok()?;
    if list["records"].as_str() != Some(&sha1_hex(canvas)) {
        return None;
    }
    let mut out = Added::new();
    for x in names {
        out.insert(x.clone(), get(&format!("{OWN}{x}"))?.into());
    }
    // A picture the archive has for Figma is not there twice.
    for x in list["images"].as_array().into_iter().flatten() {
        out.insert(x["path"].as_str()?.into(), get(&format!("images/{}", x["name"].as_str()?))?.into());
    }
    Some(out)
}

/// Turns the records into a document's files, added to those it has.
fn read_records(canvas: &[u8], mut files: Added, images: std::collections::HashMap<String, String>, lacks: &mut bool) -> Result<Added, Bad> {
    let mut f = Fig::read(canvas)?;
    f.images = images;
    let variables = f.read_variables();
    f.know_offers();
    let mut out = page::Out::new(&f);
    out.write();
    *lacks = f.lacks.get();
    if out.is_too_much() {
        return Err(Bad("This file has too many layers to open.".into()));
    }
    let fonts = if files.contains_key("fonts/fonts.css") { "<link rel=\"stylesheet\" href=\"../fonts/fonts.css\">" } else { "" };
    let mut pages = vec![];
    for (i, mut p) in std::mem::take(&mut out.pages).into_iter().enumerate() {
        let file = format!("pages/page-{}.html", i + 1);
        let mut one = json!({ "id": p.id, "name": p.name, "file": file, "artboards": p.boards });
        if p.internal {
            one["internal"] = json!(true)
        }
        if !p.props.is_empty() {
            one["props"] = p.props.into()
        }
        pages.push(one);
        let text = format!("<head>{fonts}</head><body>{}</body>", p.html.finish());
        files.insert(file, text.into_bytes().into());
    }
    let mut project = json!({ "format": "kalka", "version": 1, "root": { "id": "0:0" }, "pages": pages });
    if let Some(root) = f.find(Default::default()).map(|r| f.fields(r)) {
        if root.word(key::documentColorProfile) == "DISPLAY_P3" {
            project["settings"] = json!({ "colorSpace": "display-p3" })
        }
        let ours = root.ours();
        let told = |k: &str| serde_json::from_str::<Value>(&ours.text(k)).ok();
        if let Some(id @ Value::String(_)) = told("documentId") {
            project["root"]["id"] = id
        }
        let mut props: library::Props = record::OF_ROOT.iter().filter_map(|k| Some((k.to_string(), told(k)?))).collect();
        let entries = root.entries(&record::OF_ROOT);
        if !entries.is_empty() {
            props.insert("pluginData".into(), entries.into());
        }
        if !props.is_empty() {
            project["root"]["props"] = props.into()
        }
    }
    if !variables.is_empty() {
        project["variables"] = variables.listed();
        files.insert("design-system/tokens.json".into(), format!("{:#}\n", variables.tokens()).into_bytes().into());
        files.insert("design-system/tokens.css".into(), variables.sheet().into_bytes().into());
    }
    files.insert("styles.css".into(), (&b"[hidden] {\n  display: none !important;\n}\n"[..]).into());
    files.insert("project.json".into(), project.to_string().into_bytes().into());
    Ok(files)
}
