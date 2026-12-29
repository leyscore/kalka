// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layers of a document as files. One call for the app, the agents and a command line: a page's layers and a
//! format in, files out. Nothing here opens a window or a file; pictures and drawings ask the engine.
pub mod block;
mod excerpt;
mod fonts;
pub mod ground;
mod html;
mod links;
pub mod look;
pub mod markup;
mod masks;
pub mod outline;
mod pdf;
pub mod plain;
mod pptx;
pub mod react;
mod picture;
mod scene;
mod settings;
mod sheet;
mod shot;
pub mod site;
mod soft;
mod svg;
mod tailwind;
pub mod tree;

use kalka_doc::{Doc, Id};
pub use excerpt::Excerpt;
pub use links::Links;
pub use picture::{Bitmap, write_picture};
pub use settings::*;
pub use shot::{Studio, TOO_LARGE, Taken, fits};

/// Reads a file of the document's folder, by its path in it.
pub type Read<'a> = &'a dyn Fn(&str) -> Option<Vec<u8>>;

/// One exported layer: its box on the canvas, `[x, y, width, height]`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Root {
    pub id: Id,
    pub rect: [f32; 4],
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Format {
    /// A page that opens by itself, with CSS.
    Html,
    /// The same with Tailwind utilities, and the CSS of those it uses.
    TailwindHtml,
    /// React elements with Tailwind utilities.
    Jsx,
    Svg,
    Pdf,
    Pptx,
    Png,
    Jpg,
    Webp,
    /// Films of a frame, while its animations play.
    Mp4,
    Webm,
    Gif,
}
impl Format {
    pub fn extension(self) -> &'static str {
        match self {
            Format::Html | Format::TailwindHtml => "html",
            Format::Jsx => "jsx",
            f => f.id(),
        }
    }
    /// What a document calls it.
    pub fn id(self) -> &'static str {
        match self {
            Format::Html => "html",
            Format::TailwindHtml => "html-tailwind",
            Format::Jsx => "tailwind-jsx",
            Format::Svg => "svg",
            Format::Pdf => "pdf",
            Format::Pptx => "pptx",
            Format::Png => "png",
            Format::Jpg => "jpg",
            Format::Webp => "webp",
            Format::Mp4 => "mp4",
            Format::Webm => "webm",
            Format::Gif => "gif",
        }
    }
    /// What people call it, the same in every language.
    pub fn label(self) -> &'static str {
        match self {
            Format::Html => "HTML",
            Format::TailwindHtml => "HTML, Tailwind",
            Format::Jsx => "React, Tailwind",
            Format::Svg => "SVG",
            Format::Pdf => "PDF",
            Format::Pptx => "PPTX",
            Format::Png => "PNG",
            Format::Jpg => "JPG",
            Format::Webp => "WEBP",
            Format::Mp4 => "MP4",
            Format::Webm => "WebM",
            Format::Gif => "GIF",
        }
    }
    /// Pictures have a scale.
    pub fn is_picture(self) -> bool {
        matches!(self, Format::Png | Format::Jpg | Format::Webp)
    }
    /// Films have a scale, a pace and a length. This crate only names them: the app draws them.
    pub fn is_film(self) -> bool {
        matches!(self, Format::Mp4 | Format::Webm | Format::Gif)
    }
    /// How many pictures a second a film can have. A GIF counts time in hundredths.
    pub fn paces(self) -> [u32; 4] {
        if self == Format::Gif { [10, 20, 25, 50] } else { [15, 24, 30, 60] }
    }
}

#[derive(Clone, Debug)]
pub struct Options {
    pub format: Format,
    /// The name of the file, without its extension.
    pub name: String,
    /// Images and fonts inside the page rather than in a folder beside it.
    pub embed: bool,
    /// For HTML: only the markup and its styles, to paste into another page.
    pub fragment: bool,
    /// Every element says which layer it is, in `data-kalka-node-id`.
    pub marks: bool,
}
impl Default for Options {
    fn default() -> Options {
        Options { format: Format::Html, name: "export".into(), embed: false, fragment: false, marks: false }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct File {
    /// Relative, with `/` between its parts.
    pub path: String,
    pub bytes: Vec<u8>,
}

/// Why nothing came out, in words for a person.
#[derive(Clone, Debug, PartialEq)]
pub struct Failed(pub &'static str);

/// Layers of one page as CSS to paste, each under its name when there are several.
pub fn css_of(d: &Doc, roots: &[Root], read: Read) -> String {
    let Some(page) = roots.first().and_then(|r| d.page_of(r.id)) else { return String::new() };
    let paper = look::Paper::new(d, read, page, roots);
    let name = |r: &Root| if roots.len() > 1 { format!("/* {} */\n", d.layer_name(r.id).replace("*/", "* /")) } else { String::new() };
    roots.iter().map(|r| name(r) + &paper.css(r)).collect::<Vec<_>>().join("\n")
}

/// Writes layers of one page. The first file is the one asked for, the others are what it links to. SVG, PDF
/// and PPTX ask the engine where everything is: `Studio::draw` writes them.
pub fn export(d: &Doc, roots: &[Root], read: Read, o: &Options) -> Result<Vec<File>, Failed> {
    let roots = outermost(d, roots);
    let Some(first) = roots.first() else { return Err(Failed("There is nothing to export.")) };
    let Some(page) = d.page_of(first.id) else { return Err(Failed("There is nothing to export.")) };
    // Utilities stand for what a `<style>` among the layers says.
    let paper = look::Paper::new(d, read, page, if o.format == Format::Html { &roots } else { &[] });
    let page = &d.pages()[page];
    let (main, mut files) = match o.format {
        Format::Html | Format::TailwindHtml => html::write(&paper, &roots, o, o.format == Format::TailwindHtml, &page.file, &page.head, &page.name),
        Format::Jsx => react::write(&paper, &roots, o, &page.file),
        _ => return Err(Failed("This format needs the engine.")),
    };
    files.insert(0, File { path: format!("{}.{}", safe_name(&o.name), o.format.extension()), bytes: main.into_bytes() });
    Ok(files)
}

/// Each layer once, without those inside another of the list, which come with it.
fn outermost(d: &Doc, roots: &[Root]) -> Vec<Root> {
    let ids: std::collections::HashSet<Id> = roots.iter().map(|r| r.id).collect();
    let mut seen = std::collections::HashSet::new();
    roots.iter().filter(|r| seen.insert(r.id) && !d.up(r.id).skip(1).any(|u| ids.contains(&u))).copied().collect()
}

/// The smallest box around every root.
pub(crate) fn around(roots: &[Root]) -> [f32; 4] {
    let edge = |i: usize, far: bool| roots.iter().map(move |r| r.rect[i] + if far { r.rect[i + 2] } else { 0.0 });
    let (x, y) = (edge(0, false).fold(f32::MAX, f32::min), edge(1, false).fold(f32::MAX, f32::min));
    [x, y, edge(0, true).fold(f32::MIN, f32::max) - x, edge(1, true).fold(f32::MIN, f32::max) - y]
}

/// A layer's name as a file name: it may hold separators, `..` or control characters, which would write
/// somewhere else, or a name Windows keeps for itself.
pub fn safe_name(name: &str) -> String {
    let mut out: String = name.chars().filter(|c| !c.is_control()).map(|c| if "/\\:*?\"<>|".contains(c) { '_' } else { c }).collect();
    while out.contains("..") {
        out = out.replace("..", "_")
    }
    // A layer named after a whole paragraph would make a name no disk takes.
    let mut end = out.len().min(80);
    while !out.is_char_boundary(end) {
        end -= 1
    }
    let t = out[..end].trim_matches(|c: char| c == '.' || c.is_whitespace());
    let stem = t.split('.').next().unwrap_or(t).to_ascii_lowercase();
    let kept = matches!(stem.as_str(), "con" | "prn" | "aux" | "nul") || stem.len() == 4 && (stem.starts_with("com") || stem.starts_with("lpt")) && stem.ends_with(|c: char| c.is_ascii_digit());
    if t.is_empty() {
        "export".into()
    } else if kept {
        format!("_{t}")
    } else {
        t.into()
    }
}
