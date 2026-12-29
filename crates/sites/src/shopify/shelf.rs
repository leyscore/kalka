// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Where the files of the theme are: at Shopify, or in a folder of this computer. Shopify lets few apps write in a
//! theme; a folder its own tool pulled (`shopify theme pull`), or one kept in Git, is open to whoever owns it, and goes
//! back by the same way.
use super::content::all_pages;
use super::door::Door;
use super::theme::{DATA, File, Kinds, schemes};
use crate::{Trouble, public_words, s};
use serde_json::json;
use std::collections::BTreeMap;
use std::io::{ErrorKind, Write};
use std::path::PathBuf;

/// What has something to say of what a page is made of.
const TOLD: &[&str] = &["sections/*", "blocks/*", "templates/*.json", "config/settings_data.json", "config/settings_schema.json", "locales/*.default.schema.json"];
/// The most files a theme can have is a little more than this, pictures and code included.
const MOST: usize = 5000;
/// No file of data or of code is larger.
const LARGE: u64 = 4 << 20;

#[derive(Clone, Debug)]
pub enum Shelf {
    /// A theme of the shop, by its number.
    Shop(String),
    Folder(PathBuf),
}
/// A theme once read. What a file of data holds is asked again each time; what its code says is not.
pub struct Theme {
    pub shelf: Shelf,
    pub kinds: Kinds,
    pub schemes: Vec<(String, String)>,
    /// Its files of data.
    pub files: Vec<String>,
}
fn broken(e: &std::io::Error) -> Trouble {
    Trouble::Refused("folder".into(), e.to_string())
}
fn is_told(name: &str) -> bool {
    TOLD.iter().any(|t| t.split_once('*').map_or(*t == name, |(a, b)| name.starts_with(a) && name.ends_with(b)))
}
impl Shelf {
    pub fn read(self, door: &mut Door) -> Result<Theme, Trouble> {
        let mut kinds = Kinds::default();
        let all = match &self {
            Shelf::Shop(id) => {
                let mut all = BTreeMap::new();
                for n in all_pages(door, FILES, json!({ "id": id, "names": TOLD }), "theme.files", MOST)? {
                    all.insert(s(&n["filename"]), text(door, &n["body"])?);
                }
                all
            }
            Shelf::Folder(at) => {
                let mut all = BTreeMap::new();
                for d in ["sections", "blocks", "templates", "config", "locales"] {
                    let inside = match kalka_here::fs::read_dir(at.join(d)) {
                        Ok(i) => i,
                        Err(e) if e.kind() == ErrorKind::NotFound => continue,
                        Err(e) => return Err(broken(&e)),
                    };
                    for f in inside {
                        let name = format!("{d}/{}", f.map_err(|e| broken(&e))?.file_name().to_string_lossy());
                        if is_told(&name)
                            && let Some(t) = self.file(door, &name)?
                        {
                            all.insert(name, t);
                        }
                    }
                }
                // Another folder than that of a theme would only be filled with files nobody reads.
                if !all.contains_key(DATA) {
                    return Err(Trouble::Refused("folder".into(), String::new()));
                }
                all
            }
        };
        for (n, t) in &all {
            kinds.learn(n, t)
        }
        let data = all.get(DATA).and_then(|t| File::read(t)).map(|f| f.tree).unwrap_or_default();
        let files = all.into_iter().filter(|(n, t)| (n == DATA || n.starts_with("templates/") || n.starts_with("sections/")) && n.ends_with(".json") && File::read(t).is_some()).map(|f| f.0).collect();
        Ok(Theme { shelf: self, schemes: schemes(&kinds, &data), kinds, files })
    }
    /// A file as it is now, or nothing.
    pub fn file(&self, door: &mut Door, name: &str) -> Result<Option<String>, Trouble> {
        match self {
            Shelf::Shop(id) => {
                let v = door.ask(FILES, json!({ "id": id, "names": [name], "first": 1 }))?;
                if v["theme"].is_null() {
                    return Err(Trouble::Refused("gone".into(), String::new()));
                }
                v["theme"]["files"]["nodes"].get(0).map(|n| text(door, &n["body"])).transpose()
            }
            Shelf::Folder(at) => {
                let at = at.join(name);
                match kalka_here::fs::metadata(&at) {
                    Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
                    Ok(m) if m.is_file() && m.len() <= LARGE => {}
                    Ok(_) => return Ok(None),
                    Err(e) => return Err(broken(&e)),
                }
                let bytes = kalka_here::fs::read(&at).map_err(|e| broken(&e))?;
                Ok(String::from_utf8(bytes).ok())
            }
        }
    }
    pub fn write(&self, door: &mut Door, name: &str, text: &str) -> Result<(), Trouble> {
        match self {
            Shelf::Shop(id) => {
                let q = "mutation($id:ID!,$files:[OnlineStoreThemeFilesUpsertFileInput!]!){themeFilesUpsert(themeId:$id,files:$files){job{id done} userErrors{code filename message}}}";
                door.change(q, json!({ "id": id, "files": [{ "filename": name, "body": { "type": "TEXT", "value": text } }] })).map(drop)
            }
            Shelf::Folder(at) => {
                let to = at.join(name);
                // Beside it, then in its place: the tool of Shopify that watches the folder never sees half a file.
                let part = at.join("config").join(format!(".kalka-{}.part", std::process::id()));
                let done = kalka_here::fs::File::create(&part).and_then(|mut f| f.write_all(text.as_bytes()).and_then(|()| f.sync_all())).and_then(|()| kalka_here::fs::rename(&part, &to));
                if done.is_err() {
                    let _ = kalka_here::fs::remove_file(&part);
                }
                done.map_err(|e| broken(&e))
            }
        }
    }
    /// Only for a file a change of Kalka made.
    pub fn delete(&self, door: &mut Door, name: &str) -> Result<(), Trouble> {
        match self {
            Shelf::Shop(id) => {
                if self.file(door, name)?.is_none() {
                    return Ok(());
                }
                door.change("mutation($id:ID!,$files:[String!]!){themeFilesDelete(themeId:$id,files:$files){userErrors{code filename message}}}", json!({ "id": id, "files": [name] })).map(drop)
            }
            Shelf::Folder(at) => match kalka_here::fs::remove_file(at.join(name)) {
                Err(e) if e.kind() != ErrorKind::NotFound => Err(broken(&e)),
                _ => Ok(()),
            },
        }
    }
    /// Says which theme it is, for a change not to be written in another.
    pub fn name(&self) -> String {
        match self {
            Shelf::Shop(id) => id.clone(),
            Shelf::Folder(at) => at.to_string_lossy().into_owned(),
        }
    }
}
const FILES: &str = "query($id:ID!,$names:[String!],$first:Int!,$after:String){theme(id:$id){files(filenames:$names,first:$first,after:$after){nodes{filename body{...on OnlineStoreThemeFileBodyText{content} ...on OnlineStoreThemeFileBodyUrl{url}}} pageInfo{hasNextPage endCursor}}}}";
/// A large one is not given at once, but where to find it.
fn text(door: &Door, body: &serde_json::Value) -> Result<String, Trouble> {
    match body["url"].as_str() {
        Some(at) => public_words(door.net(), at),
        None => Ok(s(&body["content"])),
    }
}
/// The theme visitors see.
pub fn main(door: &mut Door) -> Result<Option<Shelf>, Trouble> {
    let v = door.ask("{themes(first:1,roles:[MAIN]){nodes{id}}}", json!({}))?;
    Ok(v["themes"]["nodes"][0]["id"].as_str().map(|i| Shelf::Shop(i.into())))
}
