// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the panel asks of the disk, on other threads: the files of a folder, what Git says of them, and what one
//! file holds.
use super::note::{self, Block};
use super::tree::{self, MOST};
use crate::files::Files;
use kalka_canvas::{STACK, Shot};
use kalka_doc::name;
use kalka_files::{Copy, Folder};
use kalka_gfx::Rect;
use kalka_versions::{Git, Mark};
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

/// What is shown as words, and what is read at all.
const MOST_TEXT: usize = 4 << 20;
const MOST_BYTES: u64 = 64 << 20;
/// The sides of a picture on screen, in pixels.
const MOST_SIDE: u32 = 2048;
/// What is no part of a design, and may hold thousands of files.
const ASIDE: [&str; 2] = ["node_modules", "target"];

/// Every file of a folder. Links are not followed: they may lead out of it.
pub fn list(root: &Path) -> Result<Vec<String>, String> {
    let mut out = vec![];
    let mut todo = vec![(String::new(), 0)];
    kalka_here::fs::read_dir(root).map_err(|e| e.to_string())?;
    while let Some((at, deep)) = todo.pop() {
        for e in kalka_here::fs::read_dir(root.join(&at)).into_iter().flatten().flatten() {
            let (Ok(name), Ok(kind)) = (e.file_name().into_string(), e.file_type()) else { continue };
            if name.starts_with('.') || ASIDE.contains(&name.as_str()) {
                continue;
            }
            let file = if at.is_empty() { name } else { format!("{at}/{name}") };
            if kind.is_dir() && deep < 12 {
                todo.push((file, deep + 1))
            } else if kind.is_file() {
                out.push(file);
                if out.len() == MOST {
                    return Ok(out);
                }
            }
        }
    }
    Ok(out)
}

/// What Git says of the files of this folder, by their paths in it. Nothing when it is in no repository, or when
/// Git is not there.
pub fn marks(folder: &Path) -> BTreeMap<String, Mark> {
    let read = || {
        let folder = kalka_here::fs::canonicalize(&folder).ok()?;
        let root = folder.ancestors().find(|d| kalka_here::exists(&d.join(".git")))?;
        let ours = folder.strip_prefix(root).ok()?.to_str()?.replace('\\', "/");
        let ours = if ours.is_empty() { ours } else { ours + "/" };
        let repo = Git::new(kalka_sys::programs::find("git")?, &folder).read().ok()??;
        Some(repo.files.into_iter().filter_map(|(f, m)| Some((f.strip_prefix(&ours)?.to_string(), m))).filter(|(f, _)| !f.split('/').any(|p| p.starts_with('.'))).take(MOST).collect())
    };
    read().unwrap_or_default()
}

/// The files a save would write, and those the document has besides.
pub fn list_unsaved(place: &Folder, copy: &Copy, added: impl Iterator<Item = String>) -> Result<Vec<String>, String> {
    let mut all: Vec<String> = place.texts(copy).map_err(|e| e.0)?.into_keys().chain(added).collect();
    for folder in ["assets", "assets/images", "assets/videos"] {
        all.extend(place.names_in(folder).into_iter().map(|n| format!("{folder}/{n}")))
    }
    // Each family has a folder of its own.
    all.extend(place.names_under("fonts").into_iter().map(|n| format!("fonts/{n}")));
    Ok(all)
}

pub struct Pixels {
    pub size: (u32, u32),
    pub bytes: Vec<u8>,
}
#[derive(Default)]
pub struct Read {
    pub text: Option<String>,
    pub note: Option<Vec<Block>>,
    pub picture: Option<Pixels>,
}

/// Where a file is read from.
pub enum From {
    Disk(Folder),
    /// The document is no folder yet: what a save would write.
    Copy(Folder, Copy, Arc<Files>),
}
impl From {
    fn read(&self, file: &str) -> Result<Vec<u8>, String> {
        let gone = || crate::t("This file could not be read.").to_string();
        match self {
            From::Disk(f) => {
                if kalka_here::fs::metadata(f.path.join(file)).map_err(|_| gone())?.len() > MOST_BYTES {
                    return Err(crate::t("This file is too large to be shown.").into());
                }
                f.read(file).ok_or_else(gone)
            }
            From::Copy(f, copy, files) => f.texts(copy).map_err(|e| e.0)?.remove(file).or_else(|| files.read(file)).ok_or_else(gone),
        }
    }
}

pub fn read(from: &From, file: &str) -> Result<Read, String> {
    let bytes = from.read(file)?;
    let mut out = Read::default();
    if tree::is_picture(file) {
        out.picture = if tree::ending(file) == "svg" { drawing(&bytes) } else { picture(&bytes) }
    }
    if out.picture.is_none() && bytes.len() <= MOST_TEXT && !bytes.contains(&0) {
        out.text = String::from_utf8(bytes).ok()
    }
    if let Some(t) = &out.text {
        out.note = (tree::is_markdown(file) && t.len() <= note::MOST).then(|| note::read(t))
    }
    Ok(out)
}

/// The card wants colours that count how much they let through.
fn ready(size: (u32, u32), mut bytes: Vec<u8>) -> Pixels {
    for p in bytes.chunks_exact_mut(4) {
        let a = p[3] as u16;
        p[..3].iter_mut().for_each(|c| *c = (*c as u16 * a / 255) as u8)
    }
    Pixels { size, bytes }
}
fn picture(bytes: &[u8]) -> Option<Pixels> {
    let mut r = image::ImageReader::new(std::io::Cursor::new(bytes)).with_guessed_format().ok()?;
    let mut most = image::Limits::default();
    (most.max_image_width, most.max_image_height) = (Some(20_000), Some(20_000));
    r.limits(most);
    let mut d = r.into_decoder().ok()?;
    let turned = image::ImageDecoder::orientation(&mut d).unwrap_or(image::metadata::Orientation::NoTransforms);
    let mut i = image::DynamicImage::from_decoder(d).ok()?;
    i.apply_orientation(turned);
    if i.width().max(i.height()) > MOST_SIDE {
        i = i.resize(MOST_SIDE, MOST_SIDE, image::imageops::FilterType::Triangle)
    }
    Some(ready((i.width(), i.height()), i.into_rgba8().into_raw()))
}
/// An SVG, drawn by the engine on white as a page of a document would show it.
fn drawing(bytes: &[u8]) -> Option<Pixels> {
    const FILE: &str = "assets/images/drawing.svg";
    let (w, h) = size_of_drawing(std::str::from_utf8(bytes).ok()?);
    let scale = 1024.0 / w.max(h);
    let (w, h) = ((w * scale).max(1.0), (h * scale).max(1.0));
    let mut d = kalka_files::blank();
    let board = kalka_files::add_artboard(&mut d, 0, "Drawing", (0.0, 0.0, w, h));
    d.read_nodes(&format!("<img src=\"../{FILE}\" style=\"position:absolute;left:0;top:0;width:{w}px;height:{h}px\">"), board);
    d.set_attr(board, name::STYLE, &format!("width:{w}px;height:{h}px;background:#fff"));
    let bytes: Arc<[u8]> = bytes.into();
    let shot = Shot::at(&d, board, Arc::new(move |f: &str| (f == FILE).then(|| bytes.to_vec().into())));
    let draw = move || {
        let (w, h, px) = shot.open().picture(Rect::new(0.0, 0.0, w, h), 1.0);
        Pixels { size: (w, h), bytes: px }
    };
    kalka_here::thread::Builder::new().stack_size(STACK).spawn(draw).ok()?.join().ok()
}
/// What the first tag of an SVG says of its size.
fn size_of_drawing(s: &str) -> (f32, f32) {
    let tag = s.find("<svg").map_or("", |i| s[i..].split('>').next().unwrap_or(""));
    let says = |name: &str| {
        let v = tag.split_once(&format!(" {name}="))?.1;
        let quote = v.chars().next().filter(|c| "\"'".contains(*c))?;
        v[1..].split(quote).next()
    };
    let is_size = |(w, h): &(f32, f32)| *w > 0.0 && *h > 0.0 && w.is_finite() && h.is_finite() && (0.01..100.0).contains(&(w / h));
    let number = |n: &str| says(n)?.trim().trim_end_matches("px").parse::<f32>().ok();
    let of_view = || {
        let v: Vec<f32> = says("viewBox")?.split([' ', ',']).filter(|v| !v.is_empty()).filter_map(|v| v.parse().ok()).collect();
        (v.len() == 4).then(|| (v[2], v[3]))
    };
    of_view().filter(is_size).or_else(|| number("width").zip(number("height")).filter(is_size)).unwrap_or((1.0, 1.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_drawing_says_its_size() {
        assert_eq!(size_of_drawing("<?xml?><svg xmlns='x' viewBox=\"0 0 24 12\" width='3'>"), (24.0, 12.0));
        assert_eq!(size_of_drawing("<svg width=\"30px\" height=\"10\"><rect width='1'/>"), (30.0, 10.0));
        for odd in ["", "<svg", "<svg width=é height=", "<svg viewBox='0 0 0 0'>", "<svg viewBox='a b NaN inf' >", "<svg width='1' height='900'>"] {
            assert_eq!(size_of_drawing(odd), (1.0, 1.0), "{odd}")
        }
    }
    #[test]
    fn a_svg_is_drawn_and_what_is_no_picture_is_not() {
        let p = drawing(b"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 2 1'><rect width='2' height='1' fill='#ff0000'/></svg>").unwrap();
        assert_eq!(p.size, (1024, 512));
        let mid = (256 * 1024 + 512) * 4;
        assert_eq!(p.bytes[mid..mid + 4], [255, 0, 0, 255]);
        assert!(picture(b"no").is_none() && drawing(b"\xff").is_none())
    }
    #[test]
    fn the_list_leaves_out_what_is_hidden_and_never_leaves_the_folder() {
        let root = std::env::temp_dir().join(format!("kalka-folder-{}", kalka_here::run_number()));
        let _ = kalka_here::fs::remove_dir_all(&root);
        for f in ["pages/a.html", ".git/config", "node_modules/x/y.js", "assets/images/b.png", "Notes.md"] {
            let p = root.join(f);
            kalka_here::fs::create_dir_all(p.parent().unwrap()).unwrap();
            kalka_here::fs::write(p, "x").unwrap()
        }
        #[cfg(unix)]
        std::os::unix::fs::symlink("/etc", root.join("out")).unwrap();
        let mut all = list(&root).unwrap();
        all.sort();
        assert_eq!(all, ["Notes.md", "assets/images/b.png", "pages/a.html"]);
        kalka_here::fs::remove_dir_all(&root).unwrap();
        assert!(list(&root).is_err())
    }
}
