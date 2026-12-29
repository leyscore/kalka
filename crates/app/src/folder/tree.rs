// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A folder as the rows of a tree, and what each of its files is.
use kalka_ui::Icon;
use kalka_ui::theme::*;
use kalka_versions::Mark;
use std::cmp::Ordering;
use std::collections::{BTreeMap, HashSet};

/// Files more than that are left out: a folder that holds them is no document.
pub const MOST: usize = 5000;

#[derive(Clone, PartialEq, Debug)]
pub struct Row {
    /// From the folder, with `/` between its parts.
    pub path: String,
    /// Where its name begins in `path`.
    name: usize,
    pub depth: usize,
    pub folder: bool,
    pub shut: bool,
    /// What Git says of a file; a folder has one when something in it changed.
    pub mark: Option<Mark>,
}
impl Row {
    pub fn name(&self) -> &str {
        &self.path[self.name..]
    }
}

/// The folders of a level first, each kind by name whatever its capitals.
fn order(a: &str, b: &str) -> Ordering {
    let (mut a, mut b) = (a, b);
    loop {
        match (a.split_once('/'), b.split_once('/')) {
            (Some((x, p)), Some((y, q))) if x == y => (a, b) = (p, q),
            (Some((x, _)), Some((y, _))) => return by_name(x, y),
            (Some(_), None) => return Ordering::Less,
            (None, Some(_)) => return Ordering::Greater,
            (None, None) => return by_name(a, b),
        }
    }
}
fn by_name(a: &str, b: &str) -> Ordering {
    a.to_lowercase().cmp(&b.to_lowercase()).then_with(|| a.cmp(b))
}

/// The rows of these files; a folder in `shut` hides what it holds.
pub fn rows(files: &[String], marks: &BTreeMap<String, Mark>, shut: &HashSet<String>) -> Vec<Row> {
    let mut files: Vec<&str> = files.iter().map(String::as_str).chain(marks.keys().map(String::as_str)).collect();
    files.sort_by(|a, b| order(a, b));
    files.dedup();
    let changed = |folder: &str| marks.range(format!("{folder}/")..).next().is_some_and(|(f, _)| f.strip_prefix(folder).is_some_and(|r| r.starts_with('/')));
    let mut out: Vec<Row> = vec![];
    let mut last = "";
    for f in files {
        let mut hidden = false;
        let mut name = 0;
        let mut depth = 0;
        for (at, _) in f.match_indices('/') {
            let folder = &f[..at];
            if !hidden && !last.starts_with(&f[..=at]) {
                out.push(Row { path: folder.into(), name, depth, folder: true, shut: shut.contains(folder), mark: changed(folder).then_some(Mark::Changed) })
            }
            hidden |= shut.contains(folder);
            (name, depth) = (at + 1, depth + 1)
        }
        if !hidden {
            out.push(Row { path: f.into(), name, depth, folder: false, shut: false, mark: marks.get(f).copied() })
        }
        last = f
    }
    out
}

pub fn ending(file: &str) -> String {
    let name = file.rsplit('/').next().unwrap_or(file);
    name.rsplit_once('.').map(|n| n.1.to_ascii_lowercase()).unwrap_or_default()
}
pub fn is_picture(file: &str) -> bool {
    matches!(ending(file).as_str(), "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg")
}
pub fn is_markdown(file: &str) -> bool {
    ending(file) == "md"
}
/// One of the notes the person writes for agents.
pub fn is_note(file: &str) -> bool {
    file.starts_with("instructions/") && matches!(ending(file).as_str(), "md" | "txt")
}

const NOTE: Ink = Ink::new(0xe08a68, 0xb4532f);
const FILE: Ink = Ink::new(0x7ccf93, 0x1f7a3d);

/// The icon of a row and its colour: a folder has that of its part of the document, a file that of what it holds.
pub fn look(r: &Row) -> (Icon, Ink) {
    let top = r.path.split('/').next().unwrap_or_default();
    if r.folder {
        let ink = match top {
            "pages" => ACCENT_TEXT,
            "design-system" => COMPONENT,
            "assets" | "fonts" => FILE,
            "instructions" => NOTE,
            _ => INK_MUTED,
        };
        return (Icon::Folder, ink);
    }
    match ending(&r.path).as_str() {
        _ if is_picture(&r.path) || ending(&r.path) == "avif" => (Icon::Picture, FILE),
        "html" | "htm" => (Icon::Browser, ACCENT_TEXT),
        "css" => (Icon::Brush, COMPONENT),
        "json" => (Icon::Brackets, COMPONENT),
        _ if r.path.starts_with("instructions/skills/") => (Icon::Wand, NOTE),
        _ if top == "instructions" => (Icon::Book, NOTE),
        "md" | "txt" => (Icon::NoteFile, INK_MUTED),
        "js" | "mjs" | "ts" | "tsx" | "jsx" | "yaml" | "yml" | "toml" => (Icon::SourceCode, INK_MUTED),
        "ttf" | "otf" | "woff" | "woff2" => (Icon::Letter, FILE),
        _ => (Icon::File, INK_MUTED),
    }
}
pub fn ink_of(m: Mark) -> Ink {
    match m {
        Mark::New => FILE,
        Mark::Changed | Mark::Moved => ACCENT_TEXT,
        Mark::Deleted | Mark::Clash => DANGER,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shown(files: &[&str], marks: &[(&str, Mark)], shut: &[&str]) -> Vec<String> {
        let files: Vec<String> = files.iter().map(|s| s.to_string()).collect();
        let marks = marks.iter().map(|(f, m)| (f.to_string(), *m)).collect();
        let shut = shut.iter().map(|s| s.to_string()).collect();
        rows(&files, &marks, &shut).iter().map(|r| format!("{}{}{}{}", " ".repeat(r.depth), r.name(), if r.folder { "/" } else { "" }, r.mark.map_or("", kalka_versions::letter))).collect()
    }

    #[test]
    fn folders_come_first_and_a_shut_one_hides_what_it_holds() {
        let files = ["styles.css", "Notes.md", "pages/b.html", "pages/A.html", "pages/old/c.html", "assets/images/x.png", "pages.txt", "assets-old/y.png"];
        assert_eq!(shown(&files, &[], &["assets"]), ["assets/", "assets-old/", " y.png", "pages/", " old/", "  c.html", " A.html", " b.html", "Notes.md", "pages.txt", "styles.css"]);
        assert_eq!(shown(&files[..3], &[], &["pages"]), ["pages/", "Notes.md", "styles.css"]);
        assert!(shown(&[], &[], &[]).is_empty())
    }
    #[test]
    fn folders_say_that_something_in_them_changed() {
        let marks = [("pages/a.html", Mark::Changed), ("pages/gone.html", Mark::Deleted), ("pages-2/n.html", Mark::New)];
        assert_eq!(shown(&["pages/a.html", "pages/b.html", "fonts/x.ttf"], &marks, &["pages-2"]), ["fonts/", " x.ttf", "pages/M", " a.htmlM", " b.html", " gone.htmlD", "pages-2/M"])
    }
}
