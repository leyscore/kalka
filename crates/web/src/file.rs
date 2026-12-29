// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Files of this computer: a page with what is beside it, a picture, a drawing.
use crate::page::{Source, WINDOW, document};
use crate::{Get, Why, address, css, deep, get, open, web, words};
use kalka_doc::Doc;
use kalka_files::{Added, Folder};
use moteur::{Engine, Page};
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};

/// Where such a file says it is. No machine has this name.
pub(crate) const HERE: &str = "https://file.invalid/";
/// The most one file beside a page may weigh.
const ONE: u64 = 64 << 20;

thread_local! {
    static WIDE: RefCell<HashMap<PathBuf, f32>> = RefCell::default();
}
/// The next opening of this page is for a window this wide, a phone for instance.
pub fn opens_wide(path: &Path, wide: f32) {
    WIDE.with_borrow_mut(|w| w.insert(path.into(), wide.clamp(240.0, 3840.0)));
}

/// A page saved on this computer. It may use what is in its own folder, and the web, and nothing else.
pub fn from_file(path: &Path) -> Result<(Doc, Folder, Added), Why> {
    let unread = |e: std::io::Error| Why::Bad(kalka_files::Bad(e.to_string()));
    let bytes = kalka_here::fs::read(path).map_err(unread)?;
    let name = path.file_stem().unwrap_or_default().to_string_lossy().into_owned();
    let folder = kalka_here::fs::canonicalize(&path.parent().unwrap_or(Path::new(""))).map_err(unread)?;
    let mut web = web(get::Site::new(false));
    let get: Get = Box::new(move |want| {
        let (mine, far): (Vec<String>, Vec<String>) = want.into_iter().partition(|u| u.starts_with(HERE));
        let mut came: Vec<_> = mine.into_iter().filter_map(|u| Some((beside(&folder, &named(&u)?)?, u))).filter_map(|(p, u)| Some((u, kalka_here::fs::read(p).ok()?))).collect();
        came.extend(web(far));
        came
    });
    let wide = WIDE.with_borrow_mut(|w| w.remove(path)).unwrap_or(WINDOW.0);
    open(words(&bytes, ""), HERE.into(), name, css::Came::new(), get, false, (wide, WINDOW.1))
}

/// The path of a file beside a page, out of its address.
pub(crate) fn named(url: &str) -> Option<String> {
    Some(address::decode(url.strip_prefix(HERE)?.split('?').next()?))
}

/// A file of the folder, by its path. A link out of it leads nowhere.
pub(crate) fn beside(folder: &Path, file: &str) -> Option<PathBuf> {
    let inside = !file.contains(['\\', ':', '\0']) && Path::new(file).components().all(|c| matches!(c, Component::Normal(_)));
    let p = kalka_here::fs::canonicalize(&folder.join(inside.then_some(file)?)).ok()?;
    let of = kalka_here::fs::metadata(&p).ok()?;
    (p.starts_with(folder) && of.is_file() && of.len() <= ONE).then_some(p)
}

/// Whether a file of this name is one [`from_picture`] reads.
pub fn is_picture(name: &str) -> bool {
    let end = name.rsplit_once('.').map_or("", |n| n.1).to_ascii_lowercase();
    matches!(&*end, "png" | "jpg" | "jpeg" | "gif" | "webp" | "avif" | "bmp" | "ico" | "svg")
}

/// A picture on an artboard of its size. The shapes of an SVG become layers.
pub fn from_picture(file: &str, bytes: Vec<u8>) -> Result<(Doc, Folder, Added), Why> {
    let name = file.rsplit_once('.').map_or(file, |n| n.0).to_string();
    let drawn = file.to_ascii_lowercase().ends_with(".svg");
    deep(move || {
        let url = format!("{HERE}picture");
        let engine = Engine::new({
            let bytes = bytes.clone();
            move |_| Some(bytes.clone())
        });
        // Without words of its own, one that cannot be read has no size.
        let mut p = Page::open(&engine, &format!("<!doctype html><body style='margin:0'><img src='{url}' alt='' style='display:block'>"), HERE, WINDOW.0, WINDOW.1);
        p.update();
        let size = p.query("img").and_then(|i| p.rects(i).first().map(|r| (r[2], r[3]))).filter(|s| s.0 > 0.0 && s.1 > 0.0).ok_or(Why::Empty)?;
        drop(p);
        let came = css::Came::from([(url.clone(), bytes)]);
        let text = String::from_utf8_lossy(&came[&url]).into_owned();
        // What stands before the drawing is for readers of XML.
        let html = match text.find("<svg").filter(|_| drawn) {
            Some(i) => text[i..].to_string(),
            None => format!("<img src='{url}' alt=''>"),
        };
        document(Source { html: &html, base: HERE, name: &name, came, size: Some(size), window: WINDOW, mark: String::new(), look: String::new(), marks: false }, &mut |_| vec![]).ok_or(Why::Empty)?.map_err(Why::Bad)
    })
}
