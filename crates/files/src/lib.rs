// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A Kalka document is a folder: `project.json`, a page of HTML each in `pages/`, `styles.css`,
//! `design-system/tokens.css`, and the pictures and fonts pages use. A `.kalka` file is that folder in a
//! ZIP archive. What this app does not know in `project.json` goes back as it came.
//!
//! Nothing here runs on the window's thread but [`Copier::copy`]: it takes what a save needs out of the
//! document, and another thread writes it.
mod asset;
mod copy;
mod place;
mod rescue;
mod said;
mod thumbnail;
mod zip;

pub use asset::{asset_path, sha1_hex};
pub use copy::{Copier, Copy, whole};
pub use place::{Added, Folder, NotSaved, write_file};
pub use rescue::{Left, Rescue};
pub use said::{CATEGORIES, COMMENTS, DEV_NOTES, REVIEWS, SITE, root_props};
pub use thumbnail::{set_thumbnail, thumbnail};
pub use zip::{Index, Writer, is_zip};

use kalka_doc::{Doc, Id, NONE, Page, name};
use serde_json::{Map, Value};
use std::collections::{BTreeSet, HashSet};
use std::path::{Component, Path};

/// The highest version of the format this app opens, and the one it writes.
const VERSION: f64 = 1.0;
pub const PROJECT: &str = "project.json";
const TOKENS: &str = "design-system/tokens.css";
const STYLES: &str = "styles.css";
/// The variables' values. Their ids and their order are a member of `project.json`, which the document
/// holds as a text of its own, so that undo has both.
pub const VARIABLES: &str = "design-system/tokens.json";
pub const VARIABLE_IDS: &str = "project.json#variables";
/// The mode each collection shows on the canvas.
pub const SHOWN_MODES: &str = "project.json#activeModes";
/// The libraries the document takes components from, and which version of each.
pub const LIBRARIES: &str = "project.json#libraries";
/// The id of the frame chosen for the picture of the document, in quotes.
const THUMBNAIL: &str = "project.json#thumbnail";
/// What apps keep about the whole document, such as the library it publishes.
pub const ROOT_PROPS: &str = "project.json#root";
const FONTS: &str = "fonts/fonts.css";

/// Why a document cannot be opened or written, in words for the person.
#[derive(Clone, Debug, PartialEq)]
pub struct Bad(pub String);
impl std::fmt::Display for Bad {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
impl std::error::Error for Bad {}

fn bad<T>(s: impl Into<String>) -> Result<T, Bad> {
    Err(Bad(s.into()))
}

/// Opens a folder or a `.kalka` file.
pub fn open(path: &Path) -> Result<(Doc, Folder), Bad> {
    open_with(path, read_place)
}
/// When another app writes the place while it is read, what came may be half of each: an archive would even open
/// with empty pages, and saving it would lose them. It is then read again.
fn open_with(path: &Path, mut read: impl FnMut(&Path, Folder) -> Result<(Doc, Folder), Bad>) -> Result<(Doc, Folder), Bad> {
    for _ in 0..8 {
        let before = Folder { path: path.into(), ..Folder::default() }.stamp();
        let r = Folder::look(path).and_then(|f| read(path, f));
        let now = Folder { path: path.into(), ..Folder::default() }.stamp();
        // What is wrong in the middle of a change says nothing of the document.
        if now == before {
            return r;
        }
        kalka_here::thread::sleep(std::time::Duration::from_millis(30))
    }
    // The files of a folder are each whole, and what changes in it is followed once it is open.
    if kalka_here::is_dir(&path) { Folder::look(path).and_then(|f| read(path, f)) } else { bad("Another app keeps writing this document. Try again in a moment.") }
}
fn read_place(path: &Path, mut f: Folder) -> Result<(Doc, Folder), Bad> {
    if !f.has(PROJECT) {
        return bad(if kalka_here::is_dir(&path) { "This folder has no project.json, so it is not a Kalka document." } else { "This file holds no project.json, so it is not a Kalka document." });
    }
    let (mut d, raw) = read_doc(&|file| f.read(file), f.list("pages"))?;
    d.name = path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    f.raw = raw;
    f.forms = d.pages().iter().enumerate().filter_map(|(i, p)| Some((p.file.clone(), String::from_utf8(f.read(&p.file)?).ok().filter(|t| *t != d.write_page(i))?.into()))).collect();
    f.pages = d.pages().iter().map(|p| p.file.clone()).collect::<BTreeSet<_>>();
    Ok((d, f))
}

/// A document made of files that are nowhere yet, as another format gives them: not saved, and with what
/// it has beside its pages.
pub fn from_files(name: &str, mut files: Added) -> Result<(Doc, Folder, Added), Bad> {
    let pages = files.keys().filter(|f| f.starts_with("pages/")).cloned().collect();
    let (mut d, raw) = read_doc(&|file| files.get(file).map(|b| b.to_vec()), pages)?;
    files.retain(|f, _| f != PROJECT && f != VARIABLES && d.pages().iter().all(|p| p.file != *f) && d.sheets().iter().all(|s| s.file != *f));
    d.name = name.into();
    d.mark_unsaved();
    Ok((d, Folder { raw, ..Folder::default() }, files))
}

/// A `.kalka` that came as bytes, as a download does: a document that is nowhere yet.
pub fn from_bytes(name: &str, bytes: &[u8]) -> Result<(Doc, Folder, Added), Bad> {
    let mut r = std::io::Cursor::new(bytes);
    let mut index = zip::Index::open(&mut r)?;
    index.enter(PROJECT);
    if !index.has(PROJECT) {
        return bad("This file holds no project.json, so it is not a Kalka document.");
    }
    let files = index.names().filter(|n| safe(n).is_some()).filter_map(|n| Some((n.to_string(), index.read(&mut r, n)?.into()))).collect();
    from_files(name, files)
}

/// Reads a document from its files; `loose` are those in `pages/`. Gives `project.json` too.
fn read_doc(read: &dyn Fn(&str) -> Option<Vec<u8>>, mut loose: Vec<String>) -> Result<(Doc, Raw), Bad> {
    let text = |file: &str| read(file).map(|b| String::from_utf8_lossy(&b).into_owned());
    let raw = text(PROJECT).unwrap_or_default();
    let Ok(Value::Object(raw)) = serde_json::from_str::<Value>(&raw) else { return bad("project.json is not valid JSON.") };
    if raw.get("version").and_then(Value::as_f64).is_some_and(|v| v > VERSION) {
        return bad("This document was saved by a newer version of Kalka.");
    }
    let mut d = Doc::new();
    // The variables first: classes use them.
    for f in [TOKENS, STYLES] {
        d.read_sheet(f, &text(f).unwrap_or_default())
    }
    if let Some(t) = text(VARIABLES) {
        d.read_text_file(VARIABLES, &t)
    }
    if let Some(v) = raw.get("variables") {
        d.read_text_file(VARIABLE_IDS, &v.to_string())
    }
    for (name, top, key) in [(SHOWN_MODES, "settings", "activeModes"), (LIBRARIES, "settings", "libraries"), (THUMBNAIL, "settings", "thumbnail")] {
        if let Some(v) = raw.get(top).and_then(|s| s.get(key)) {
            d.read_text_file(name, &v.to_string())
        }
    }
    if let Some(p) = raw.get("root").and_then(|r| r.get("props")) {
        said::read(&mut d, p)
    }
    // The fonts it brings, when it has some.
    if let Some(css) = text(FONTS) {
        d.read_sheet(FONTS, &css)
    }
    let mut places = vec![];
    for p in raw.get("pages").and_then(Value::as_array).into_iter().flatten() {
        let word = |k: &str| p.get(k).and_then(Value::as_str);
        let Some(file) = word("file").filter(|f| is_page(f) && d.pages().iter().all(|p| p.file != *f)) else { continue };
        // A page whose file is gone opens empty; the others are still there.
        let (body, read) = d.read_page(&text(file).unwrap_or_default());
        d.read_in_page(Page { id: word("id").unwrap_or(&read.id).into(), name: word("name").unwrap_or(&read.title).into(), file: file.into(), body, head: read.head, internal: p.get("internal") == Some(&Value::Bool(true)) });
        // The body holds them, so that undo, copies and rooms have them as they have those of a layer.
        if let Some(props) = p.get("props").and_then(Value::as_object).filter(|m| !m.is_empty()) {
            d.set_attr(body, name::KALKA_PROPS, &Value::Object(props.clone()).to_string())
        }
        places.extend(p.get("artboards").and_then(Value::as_array).into_iter().flatten().filter_map(|a| Some((a.get("id")?.as_str()?.to_string(), a.get("x")?.as_f64()? as f32, a.get("y")?.as_f64()? as f32))))
    }
    // A page someone put in the folder by hand opens as the others do.
    loose.retain(|f| f.ends_with(".html") && d.pages().iter().all(|p| p.file != *f));
    loose.sort();
    for file in loose {
        let (body, read) = d.read_page(&text(&file).unwrap_or_default());
        let id = if read.id.is_empty() { d.fresh_id() } else { read.id };
        let name = if read.title.is_empty() { file["pages/".len()..file.len() - ".html".len()].into() } else { read.title };
        d.read_in_page(Page { id, name, file, body, head: read.head, internal: false })
    }
    if d.pages().is_empty() {
        d.add_page("Page 1");
    }
    let mut placed = HashSet::new();
    for (id, x, y) in places {
        if let Some(i) = d.by_kalka_id(&id) {
            d.read_place(i, x, y);
            placed.insert(i);
        }
    }
    lay_out(&mut d, &placed);
    // Its place on the canvas is kept under its id: an artboard written by hand needs one.
    let nameless: Vec<Id> = d.pages().iter().flat_map(|p| d.layers(p.body)).filter(|k| !d.has_attr(*k, name::KALKA_ID)).collect();
    for k in nameless {
        let id = d.fresh_id();
        d.set_attr(k, name::KALKA_ID, &id)
    }
    d.start_history();
    Ok((d, raw))
}

/// Artboards that came without a place, as those a script writes, go side by side after the others: all at the
/// same place, only the last one would be seen.
fn lay_out(d: &mut Doc, placed: &HashSet<Id>) {
    const GAP: f32 = 100.0;
    for body in d.pages().iter().map(|p| p.body).collect::<Vec<_>>() {
        let boards: Vec<Id> = d.layers(body).filter(|i| d.is_artboard(*i)).collect();
        let wide = |d: &Doc, i: Id| d.style(i, "width").strip_suffix("px").and_then(|w| w.trim().parse::<f32>().ok()).unwrap_or(1440.0);
        let mut x = boards.iter().filter(|i| placed.contains(i)).map(|i| d.place(*i).0 + wide(d, *i) + GAP).reduce(f32::max).unwrap_or(0.0);
        for i in boards.into_iter().filter(|i| !placed.contains(i)) {
            d.read_place(i, x, 0.0);
            x += wide(d, i) + GAP
        }
    }
}

/// A path that stays in the document.
fn safe(file: &str) -> Option<&Path> {
    let p = Path::new(file);
    (!file.is_empty() && !file.contains(['\\', ':', '\0']) && p.components().all(|c| matches!(c, Component::Normal(_)))).then_some(p)
}
/// A page is never written over another kind of file, whatever `project.json` says.
fn is_page(file: &str) -> bool {
    safe(file).is_some() && file.ends_with(".html")
}
fn ends_with(path: &Path, end: &str) -> bool {
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case(end))
}

/// A whole number without a point, as the official app writes it.
fn number_of(v: f32) -> Value {
    if v.fract() == 0.0 && v.abs() < 1e9 { (v as i64).into() } else { v.into() }
}

type Raw = Map<String, Value>;

/// A new document with one page and no artboard.
pub fn blank() -> Doc {
    let mut d = Doc::new();
    for f in [TOKENS, STYLES] {
        d.read_sheet(f, if f == STYLES { "[hidden] {\n  display: none !important;\n}\n" } else { "" })
    }
    d.add_page("Page 1");
    d.start_history();
    d
}

/// Puts a new artboard on a page.
pub fn add_artboard(d: &mut Doc, page: usize, name_of: &str, r: (f32, f32, f32, f32)) -> Id {
    let id = d.create("div");
    d.set_attr(id, name::KALKA_NAME, name_of);
    d.set_attr(id, name::STYLE, &format!("width: {}px; height: {}px; background-color: #ffffff; position: relative; overflow: hidden", r.2, r.3));
    d.set_place(id, r.0, r.1);
    let body = d.pages()[page].body;
    d.insert(id, body, NONE);
    id
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::path::PathBuf;

    fn save(f: &mut Folder, d: &Doc) {
        *f = f.save(&Copier::default().copy(d), &Added::new(), false).unwrap().0
    }

    fn dir(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("kalka-files-{}-{name}", kalka_here::run_number()));
        let _ = kalka_here::fs::remove_dir_all(&p);
        kalka_here::fs::create_dir_all(p.join("pages")).unwrap();
        p
    }

    #[test]
    fn what_is_not_known_goes_back() {
        let p = dir("kept");
        kalka_here::fs::write(p.join("project.json"), r#"{"format":"kalka","version":1,"root":{"id":"0:1","props":{"z":1}},"pages":[{"id":"0:3","name":"Home","file":"pages/home.html","props":{"a":2},"artboards":[{"id":"0:4","x":10,"y":-20.5}]}],"later":[1,2]}"#).unwrap();
        kalka_here::fs::write(p.join("pages/home.html"), "<body data-kalka-page=\"0:3\"><div data-kalka-id=\"0:4\">Hi</div></body>").unwrap();
        kalka_here::fs::write(p.join("pages/loose.html"), "<title>By hand</title><p>x</p>").unwrap();
        let (mut d, mut f) = open(&p).unwrap();
        let a = d.by_kalka_id("0:4").unwrap();
        assert_eq!(d.place(a), (10.0, -20.5));
        assert_eq!(d.pages().iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["Home", "loose"]);
        d.set_place(a, 30.0, 0.0);
        save(&mut f, &d);
        let raw: Value = serde_json::from_slice(&kalka_here::fs::read(p.join("project.json")).unwrap()).unwrap();
        assert_eq!(raw["later"], json!([1, 2]));
        assert_eq!(raw["root"]["props"]["z"], json!(1));
        assert_eq!(raw["pages"][0]["props"], json!({"a":2}));
        assert_eq!(raw["pages"][0]["artboards"], json!([{"id":"0:4","x":30,"y":0}]));
        // A page's own is on its body, for undo, and not in its HTML.
        let body = d.pages()[0].body;
        assert_eq!(d.attr(body, name::KALKA_PROPS), r#"{"a":2}"#);
        d.set_attr(body, name::KALKA_PROPS, r#"{"b":3}"#);
        save(&mut f, &d);
        let raw: Value = serde_json::from_slice(&kalka_here::fs::read(p.join("project.json")).unwrap()).unwrap();
        assert_eq!(raw["pages"][0]["props"], json!({"b":3}));
        assert!(!kalka_here::fs::read_to_string(p.join("pages/home.html")).unwrap().contains("kalka-props"));
        kalka_here::fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn artboards_without_a_place_go_side_by_side() {
        let p = dir("places");
        kalka_here::fs::write(p.join("project.json"), r#"{"version":1,"pages":[{"id":"0:3","name":"Home","file":"pages/home.html","artboards":[{"id":"a","x":50,"y":20}]},{"id":"0:5","name":"One","file":"pages/one.html"}]}"#).unwrap();
        let board = |id: &str| format!("<div data-kalka-id=\"{id}\" style=\"width: 300px; height: 200px\"></div>");
        kalka_here::fs::write(p.join("pages/home.html"), format!("<body>{}{}{}</body>", board("a"), board("b"), board("c"))).unwrap();
        kalka_here::fs::write(p.join("pages/one.html"), format!("<body>{}</body>", board("d"))).unwrap();
        let (d, _) = open(&p).unwrap();
        assert_eq!(["a", "b", "c", "d"].map(|i| d.place(d.by_kalka_id(i).unwrap())), [(50.0, 20.0), (450.0, 0.0), (850.0, 0.0), (0.0, 0.0)]);
        kalka_here::fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn a_page_formatted_by_someone_else_keeps_its_form() {
        let p = dir("form");
        kalka_here::fs::write(p.join("project.json"), r#"{"version":1,"pages":[{"id":"0:3","name":"Home","file":"pages/home.html","artboards":[{"id":"a","x":0,"y":0}]}]}"#).unwrap();
        let html = "<!doctype html>\n<html lang='fr'>\n<head>\n  <meta charset='utf-8'><title>Home</title>\n  <link rel=stylesheet href='../design-system/tokens.css'>\n  <link rel=stylesheet href='../styles.css'>\n</head>\n<body data-kalka-page='0:3'>\n\t<!-- the top -->\n\t<div data-kalka-id='a' style='width:300px'>\n\t\t<p data-kalka-id='b'>One</p>\n\t\t<p data-kalka-id='c'>Two</p>\n\t</div>\n</body>\n</html>\n";
        let file = p.join("pages/home.html");
        kalka_here::fs::write(&file, html).unwrap();
        let (mut d, mut f) = open(&p).unwrap();
        // Twice: what was just written is what the next save keeps to.
        for (id, was, to) in [("b", "One", "First"), ("c", "Two", "Second")] {
            let before = kalka_here::fs::read_to_string(&file).unwrap();
            let i = d.children(d.by_kalka_id(id).unwrap()).next().unwrap();
            d.set_text(i, to);
            save(&mut f, &d);
            assert_eq!(kalka_here::fs::read_to_string(&file).unwrap(), before.replace(was, to));
        }
        kalka_here::fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn variables_are_saved_and_come_back() {
        let p = dir("variables");
        let project = r#"{"version":1,"settings":{"activeModes":{"c":"m"},"z":1},"variables":[{"id":"c","later":1}]}"#;
        kalka_here::fs::write(p.join("project.json"), project).unwrap();
        kalka_here::fs::create_dir_all(p.join("design-system")).unwrap();
        kalka_here::fs::write(p.join(VARIABLES), "{ \"a\": 1 }").unwrap();
        let (mut d, mut f) = open(&p).unwrap();
        save(&mut f, &d);
        assert_eq!(kalka_here::fs::read_to_string(p.join(VARIABLES)).unwrap(), "{ \"a\": 1 }");
        let raw = |p: &Path| serde_json::from_slice::<Value>(&kalka_here::fs::read(p.join("project.json")).unwrap()).unwrap();
        assert_eq!(raw(&p)["variables"], json!([{"id":"c","later":1}]));
        d.set_text_file(VARIABLES, "{}");
        d.set_text_file(VARIABLE_IDS, "");
        d.read_text_file(SHOWN_MODES, r#"{"c":"n"}"#);
        save(&mut f, &d);
        assert_eq!(kalka_here::fs::read_to_string(p.join(VARIABLES)).unwrap(), "{}");
        assert_eq!((raw(&p).get("variables"), &raw(&p)["settings"]), (None, &json!({"activeModes":{"c":"n"},"z":1})));
        kalka_here::fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn libraries_and_the_root_are_saved() {
        let p = dir("libraries");
        kalka_here::fs::write(p.join("project.json"), r#"{"version":1,"root":{"id":"0:1","props":{"z":1}},"settings":{"libraries":{"$map":[]}}}"#).unwrap();
        let (mut d, mut f) = open(&p).unwrap();
        assert_eq!((&*d.text_file(LIBRARIES), &*d.text_file(ROOT_PROPS)), (r#"{"$map":[]}"#, r#"{"z":1}"#));
        d.read_text_file(LIBRARIES, r#"{"$map":[1]}"#);
        d.read_text_file(ROOT_PROPS, r#"{"z":2}"#);
        save(&mut f, &d);
        let raw: Value = serde_json::from_slice(&kalka_here::fs::read(p.join("project.json")).unwrap()).unwrap();
        assert_eq!((&raw["settings"]["libraries"], &raw["root"]), (&json!({"$map":[1]}), &json!({"id":"0:1","props":{"z":2}})));
        kalka_here::fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn nothing_is_read_outside() {
        let p = dir("out");
        kalka_here::fs::write(p.join("a.txt"), "in").unwrap();
        let f = Folder::look(&p).unwrap();
        assert_eq!(f.read("a.txt").as_deref(), Some(&b"in"[..]));
        for s in ["../a.txt", "/etc/passwd", "a/../../x", "", "C:\\x", "./a.txt/.."] {
            assert_eq!(f.read(s), None, "{s}")
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink("/etc/passwd", p.join("link")).unwrap();
            assert_eq!(f.read("link"), None);
        }
        kalka_here::fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn a_new_document_is_saved_and_opened() {
        let p = dir("new");
        let mut d = blank();
        let a = add_artboard(&mut d, 0, "Home", (0.0, 0.0, 390.0, 844.0));
        let html = d.outer_html(a);
        kalka_here::fs::remove_dir_all(&p).unwrap();
        Folder::default().save_as(&Copier::default().copy(&d), &Added::new(), &p).unwrap();
        let (d, _) = open(&p).unwrap();
        let a = d.layers(d.pages()[0].body).next().unwrap();
        assert_eq!(d.outer_html(a), html);
        kalka_here::fs::remove_dir_all(p).unwrap();
    }

    fn added(files: &[(&str, &[u8])]) -> Added {
        files.iter().map(|(f, b)| (f.to_string(), (*b).into())).collect()
    }
    fn html(d: &Doc) -> Vec<String> {
        (0..d.pages().len()).map(|i| d.write_page(i)).collect()
    }
    /// A document of two pages and a picture, saved in a folder.
    fn site(p: &Path) -> (Doc, Folder) {
        let mut d = blank();
        let a = add_artboard(&mut d, 0, "Home", (0.0, 0.0, 390.0, 844.0));
        d.read_nodes("<img src=\"../assets/images/a.png\"><style>@font-face { src: url(../fonts/b.woff2) }</style>", a);
        d.add_page("Two");
        d.read_nodes("<div data-kalka-props='{\"fills\":[{\"videoHash\":\"c1ed\"}]}'></div>", a);
        let files = added(&[("assets/images/a.png", b"picture"), ("assets/images/c1ed.mp4", b"clip"), ("fonts/b.woff2", b"font"), ("assets/images/taken-out.png", b"no")]);
        let (f, mut written) = Folder::default().save_as(&Copier::default().copy(&d), &files, p).unwrap();
        written.sort();
        assert_eq!(written, ["assets/images/a.png", "assets/images/c1ed.mp4", "fonts/b.woff2"]);
        (d, f)
    }

    #[test]
    fn what_another_format_gives_is_saved_whole() {
        let p = dir("given");
        let page = b"<head><link rel=\"stylesheet\" href=\"../fonts/fonts.css\"></head><body><div data-kalka-id=\"1:2\"></div></body>";
        let project = br#"{"pages":[{"id":"1:1","name":"One","file":"pages/one.html","props":{"x":1}}]}"#;
        let files = added(&[("project.json", project), ("pages/one.html", page), ("fonts/fonts.css", b"@font-face { src: url(\"F.woff2\") }"), ("fonts/F.woff2", b"font"), ("design-system/tokens.json", b"{}")]);
        let (d, f, files) = from_files("Given", files).unwrap();
        assert!(f.is_nowhere() && !d.is_saved() && files.len() == 1);
        assert_eq!((f.read("assets/x.png"), f.changed(), f.list("pages").len()), (None, None, 0));
        // Its copy after a crash has no place either, and all of it.
        let run = Rescue::start(&p.join("unsaved")).unwrap();
        run.keep(1, "Given", Some(&f), &Copier::default().copy(&d), &files).unwrap();
        drop(run);
        let run = Rescue::start(&p.join("unsaved")).unwrap();
        let (d, f, files) = run.restore(&run.left()[0]).unwrap();
        assert!(f.is_nowhere() && files.len() == 1, "{:?}", files.keys());
        let (f, written) = f.save_as(&Copier::default().copy(&d), &files, &p.join("Given.kalka")).unwrap();
        assert_eq!((written.len(), f.read(VARIABLES).as_deref()), (1, Some(&b"{}"[..])));
        let (down, f2, files) = from_bytes("Down", &kalka_here::fs::read(p.join("Given.kalka")).unwrap()).unwrap();
        assert!(html(&down) == html(&d) && down.name == "Down" && f2.is_nowhere() && files.contains_key("fonts/F.woff2"));
        assert!(from_bytes("x", b"PK no").is_err());
        assert_eq!((f.read("fonts/F.woff2").as_deref(), &f.raw["pages"][0]["props"]["x"]), (Some(&b"font"[..]), &json!(1)));
        kalka_here::fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn another_format_takes_the_pictures_along() {
        let p = dir("whole");
        let (d, f) = site(&p.join("Site"));
        let all = whole(&d, &|n| f.read(n)).unwrap();
        for n in ["assets/images/a.png", "assets/images/c1ed.mp4", "fonts/b.woff2"] {
            assert!(all.contains_key(n), "{n}")
        }
        kalka_here::fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn a_folder_and_an_archive_hold_the_same() {
        let p = dir("both");
        let (d, f) = site(&p.join("Site"));
        kalka_here::fs::write(p.join("Site/README.md"), "mine").unwrap();
        let copy = Copier::default().copy(&d);
        let (one, _) = f.save_as(&copy, &Added::new(), &p.join("One.kalka")).unwrap();
        assert!(kalka_here::is_file(&p.join("One.kalka")));
        assert_eq!(one.read("assets/images/a.png").as_deref(), Some(&b"picture"[..]));
        assert_eq!(one.read("README.md"), None);
        let (e, one) = open(&p.join("One.kalka")).unwrap();
        assert_eq!((html(&e), e.name.as_str()), (html(&d), "One"));
        // Saved again as it is, the archive is the same, byte for byte.
        let before = kalka_here::fs::read(p.join("One.kalka")).unwrap();
        one.save(&Copier::default().copy(&e), &Added::new(), false).unwrap();
        assert!(before == kalka_here::fs::read(p.join("One.kalka")).unwrap());
        // And back in a folder.
        one.save_as(&copy, &Added::new(), &p.join("Back")).unwrap();
        let (e, back) = open(&p.join("Back")).unwrap();
        assert_eq!(html(&e), html(&d));
        assert_eq!(back.read("fonts/b.woff2").as_deref(), Some(&b"font"[..]));
        // Never over a folder that holds something else.
        kalka_here::fs::create_dir(p.join("Other")).unwrap();
        kalka_here::fs::write(p.join("Other/x"), "").unwrap();
        assert!(back.save_as(&copy, &Added::new(), &p.join("Other")).is_err());
        kalka_here::fs::remove_dir_all(p).unwrap();
    }

    /// An archive replaced between the moment its list is read and the moment its pages are.
    #[test]
    fn an_archive_written_while_it_is_read_opens_whole() {
        let at = dir("meanwhile").join("One.kalka");
        let write = |name: &str| {
            let mut d = blank();
            add_artboard(&mut d, 0, name, (0.0, 0.0, 100.0, 100.0));
            Folder::default().save_as(&Copier::default().copy(&d), &Added::new(), &at).unwrap();
        };
        write("Before");
        let mut times = 0;
        let (d, f) = open_with(&at, |p, f| {
            times += 1;
            if times == 1 {
                write("After, with a name that moves the rest")
            }
            read_place(p, f)
        })
        .unwrap();
        assert_eq!((times, d.layers(d.pages()[0].body).count()), (2, 1));
        assert!(html(&d)[0].contains("After, with") && f.changed().is_none());
        // Always written: it is said, and nothing half read is opened.
        let mut n = 0;
        let r = open_with(&at, |p, f| {
            n += 1;
            write(&"longer ".repeat(n));
            read_place(p, f)
        });
        assert!(r.is_err());
        let _ = kalka_here::fs::remove_dir_all(at.parent().unwrap());
    }
    #[test]
    fn a_page_taken_out_does_not_come_back() {
        let p = dir("gone");
        for to in ["Site", "Site.kalka"] {
            let to = p.join(to);
            let (mut d, mut f) = site(&to);
            d.set_pages("Delete page", d.pages()[..1].to_vec());
            save(&mut f, &d);
            assert_eq!(open(&to).unwrap().0.pages().len(), 1);
            d.undo();
            save(&mut f, &d);
            assert_eq!(open(&to).unwrap().0.pages().len(), 2);
            assert_eq!(f.read("assets/images/a.png").as_deref(), Some(&b"picture"[..]));
        }
        kalka_here::fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn a_copy_only_writes_again_what_changed_and_is_still_right() {
        let mut d = blank();
        let ids: Vec<Id> = (0..4).map(|i| add_artboard(&mut d, 0, "A", (i as f32 * 100.0, 0.0, 50.0, 50.0))).collect();
        d.add_page("Two");
        let mut c = Copier::default();
        let mut check = |d: &Doc| {
            let copy = c.copy(d);
            assert_eq!(copy.pages.iter().map(|p| p.parts.concat()).collect::<Vec<_>>(), html(d));
        };
        check(&d);
        d.set_style(ids[1], "width", "70px");
        check(&d);
        let k = d.create("p");
        d.insert(k, ids[2], NONE);
        check(&d);
        d.set_tag(k, "h1");
        check(&d);
        d.move_to(ids[0], d.pages()[1].body, NONE);
        check(&d);
        d.move_to(ids[3], d.pages()[0].body, ids[1]);
        check(&d);
        while d.undo().is_some() {
            check(&d)
        }
    }

    #[test]
    fn what_others_change_is_noticed_and_not_lost() {
        let p = dir("others");
        for to in ["Site", "Site.kalka"] {
            let to = p.join(to);
            let (mut d, f) = site(&to);
            let (_, other) = open(&to).unwrap();
            assert_eq!(f.changed(), None);
            let a = d.layers(d.pages()[0].body).next().unwrap();
            d.set_style(a, "width", "1000px");
            let copy = Copier::default().copy(&d);
            other.save(&copy, &Added::new(), false).unwrap();
            assert!(f.changed().is_some());
            assert_eq!(f.save(&copy, &Added::new(), false).err(), Some(NotSaved::Changed));
            assert_eq!(f.save(&copy, &Added::new(), true).unwrap().0.changed(), None);
        }
        kalka_here::fs::remove_dir_all(p).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_of_a_stranger_cannot_write_outside() {
        use std::os::unix::fs::symlink;
        let p = dir("stranger");
        let (site, out) = (p.join("site"), p.join("out"));
        kalka_here::fs::create_dir_all(site.join("fonts")).unwrap();
        kalka_here::fs::create_dir_all(&out).unwrap();
        kalka_here::fs::write(out.join("a.html"), "mine").unwrap();
        kalka_here::fs::write(out.join("b"), "mine").unwrap();
        symlink(&out, site.join("pages")).unwrap();
        symlink(out.join("b"), site.join("styles.css.new")).unwrap();
        kalka_here::fs::write(site.join("project.json"), r#"{"pages":[{"id":"1","name":"A","file":"pages/a.html"},{"id":"2","name":"B","file":"project.json"},{"id":"3","name":"C","file":"../out/c.html"}]}"#).unwrap();
        let (mut d, f) = open(&site).unwrap();
        assert_eq!(d.pages().iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["A"]);
        assert_eq!(d.text_of(d.pages()[0].body), "");
        add_artboard(&mut d, 0, "x", (0.0, 0.0, 9.0, 9.0));
        assert!(f.save(&Copier::default().copy(&d), &Added::new(), false).is_err());
        assert_eq!(kalka_here::fs::read_dir(&out).unwrap().count(), 2);
        for x in ["a.html", "b"] {
            assert_eq!(kalka_here::fs::read(out.join(x)).unwrap(), b"mine")
        }
        kalka_here::fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn unsaved_work_comes_back_after_a_crash() {
        let p = dir("rescue");
        let (mut d, f) = site(&p.join("Site.kalka"));
        let base = p.join("unsaved");
        let run = Rescue::start(&base).unwrap();
        let a = d.layers(d.pages()[0].body).next().unwrap();
        d.set_style(a, "width", "1000px");
        d.read_nodes("<img src=\"../assets/images/new.png\">", a);
        run.keep(1, "Site", Some(&f), &Copier::default().copy(&d), &added(&[("assets/images/new.png", b"new")])).unwrap();
        run.keep(2, "Draft", None, &Copier::default().copy(&blank()), &Added::new()).unwrap();
        run.keep(3, "Closed", None, &Copier::default().copy(&blank()), &Added::new()).unwrap();
        run.forget(3);
        // It is still open: another window leaves it alone.
        let two = Rescue::start(&base).unwrap();
        assert_eq!(two.left(), []);
        drop(run);
        let left = two.left();
        assert_eq!(left.len(), 2);
        let one = left.iter().find(|l| l.name == "Site").unwrap();
        let (e, g, files) = two.restore(one).unwrap();
        assert_eq!(html(&e), html(&d));
        assert!(!e.is_saved());
        assert_eq!(files.keys().collect::<Vec<_>>(), ["assets/images/new.png"]);
        assert_eq!((g.read("assets/images/a.png").as_deref(), g.changed()), (Some(&b"picture"[..]), None));
        let (g, _) = g.save(&Copier::default().copy(&e), &files, false).unwrap();
        assert_eq!(g.read("assets/images/new.png").as_deref(), Some(&b"new"[..]));
        for l in &left {
            two.discard(l)
        }
        assert_eq!(two.left(), []);
        two.end();
        assert_eq!(kalka_here::fs::read_dir(&base).unwrap().count(), 0);
        kalka_here::fs::remove_dir_all(p).unwrap();
    }
}
