// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Opens designs of Paper. It has no file one can be handed: its app answers for the file that is open in it,
//! over MCP and on this computer alone, and copies layers as React code. Both say the same thing, elements
//! with their styles, and both come out as layers. Nothing of a design runs.
//!
//! What the app answers was studied from other tools that speak to it, never against the app itself.
mod app;
mod html;
mod shader;

#[cfg(test)]
mod tests;

pub use app::{HERE, from_app};
use html::{Frame, Writer};
use kalka_doc::{Doc, NONE};
use kalka_files::{Added, Folder, asset_path};
use kalka_jsx::{Kid, Tag};
use kalka_parts::variables::{VariableKind, Variables, number_of};
use kalka_style::Rgba;
use std::collections::{BTreeSet, HashMap};

/// What was read, as a new document that is not saved anywhere yet.
pub struct Came {
    pub doc: Doc,
    pub folder: Folder,
    pub added: Added,
    pub artboards: usize,
    /// Artboards the app did not give, or gave in a way that could not be read.
    pub left: usize,
    /// Pictures that did not come: they keep their address.
    pub missing: usize,
}

/// Why nothing came. The words are shown, translated.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Why {
    /// Paper is not running.
    Closed,
    NoFile,
    /// It answers so many times a week, by the person's plan.
    Limit,
    Empty,
    /// The code has classes in the place of styles.
    Classes,
    Unread,
}
impl Why {
    pub fn words(self) -> &'static str {
        match self {
            Why::Closed => "Open your file in the Paper app on this computer, then try again.",
            Why::NoFile => "Paper has no file open. Open one, then try again.",
            Why::Limit => "Paper gives no more this week: your plan there limits how often other apps can ask. You can still copy layers as React and paste them here.",
            Why::Empty => "This file has no artboard.",
            Why::Classes => "This code has its styles in classes. Copy it with inline styles, then paste it again.",
            Why::Unread => "This code could not be read.",
        }
    }
}

/// A file as Paper has it.
#[derive(Default)]
struct File {
    name: String,
    pages: Vec<Page>,
    /// Custom properties with their values.
    tokens: Vec<(String, String)>,
    left: usize,
}
struct Page {
    name: String,
    boards: Vec<Board>,
}
struct Board {
    name: String,
    frame: Frame,
    tag: Tag,
}

/// Whether a text a person pasted is React code, and not HTML.
pub fn is_code(text: &str) -> bool {
    ["style={{", "style={ {", "className=", "layer-name="].iter().any(|w| text.contains(w))
}
/// Opens React code with inline styles. What it shows from the web comes with it: call it from a thread
/// of its own.
pub fn from_code(code: &str) -> Result<Came, Why> {
    let mut kids = kalka_jsx::elements(code).map_err(|_| Why::Unread)?;
    kids.retain(|k| !matches!(k, Kid::Words(w) if w.trim().is_empty()));
    if kids.is_empty() {
        return Err(Why::Unread);
    }
    if !has_styles(&kids) && code.contains("className=") {
        return Err(Why::Classes);
    }
    // Frames are artboards; other layers copied together get one that holds them.
    let is_frame = |k: &Kid| matches!(k, Kid::Tag(t) if html::declarations(t).iter().any(|d| d.0 == "width" && d.1.ends_with("px")));
    let board = |t: Tag| Board { name: title(&t).into(), frame: Frame::default(), tag: t };
    let boards = if kids.iter().all(is_frame) {
        kids.into_iter().filter_map(|k| if let Kid::Tag(t) = k { Some(board(t)) } else { None }).collect()
    } else {
        vec![board(Tag { name: "div".into(), props: vec![], kids })]
    };
    let file = File { name: "Paper".into(), pages: vec![Page { name: "Page 1".into(), boards }], ..File::default() };
    build(file, &mut kalka_web::pictures)
}
fn title(t: &Tag) -> &str {
    ["layer-name", "layerName", "data-name"].iter().find_map(|n| t.prop(n)?.words()).unwrap_or("Paper")
}
fn has_styles(kids: &[Kid]) -> bool {
    kids.iter().any(|k| matches!(k, Kid::Tag(t) if t.prop("style").is_some() || has_styles(&t.kids)))
}

type Get<'a> = &'a mut dyn FnMut(Vec<String>) -> Vec<(String, Vec<u8>)>;

/// Room between two artboards the file does not place.
const APART: f32 = 80.0;

fn build(f: File, get: Get) -> Result<Came, Why> {
    let artboards = f.pages.iter().map(|p| p.boards.len()).sum();
    if artboards == 0 {
        return Err(if f.left > 0 { Why::Unread } else { Why::Empty });
    }
    let mut want = BTreeSet::new();
    for b in f.pages.iter().flat_map(|p| &p.boards) {
        html::wants(std::slice::from_ref(&Kid::Tag(b.tag.clone())), &mut want)
    }
    let mut added = Added::new();
    let mut files = HashMap::new();
    let wanted = want.len();
    for (address, bytes) in if want.is_empty() { vec![] } else { get(want.into_iter().collect()) } {
        let path = asset_path(&bytes);
        files.insert(address, path.clone());
        added.insert(path, bytes.into());
    }

    let mut d = kalka_files::blank();
    add_tokens(&mut d, &f.tokens);
    for (i, p) in f.pages.iter().enumerate() {
        let at = if i == 0 { 0 } else { d.add_page(&p.name) };
        let mut listed = d.pages().to_vec();
        listed[at].name = p.name.clone();
        let body = listed[at].body;
        d.set_pages("Open", listed);
        let mut next = 0.0;
        for b in &p.boards {
            let mut w = Writer { files: &files, out: String::new() };
            let place = w.artboard(&b.tag, &b.name, b.frame);
            let (x, y) = place.unwrap_or((next, 0.0));
            let wide = html::declarations(&b.tag).iter().find(|d| d.0 == "width").and_then(|d| number_of(&d.1)).map(|n| n.0).or(b.frame.size.0);
            next = f32::max(next, x + wide.unwrap_or(1440.0) as f32 + APART);
            for id in d.read_layers(&w.out) {
                d.set_place(id, x, y);
                d.insert(id, body, NONE)
            }
        }
    }
    d.name = f.name;
    d.start_history();
    d.mark_unsaved();
    let missing = wanted - files.len();
    Ok(Came { doc: d, folder: Folder::default(), added, artboards, left: f.left, missing })
}

/// Tokens as variables that keep their custom property: the layers name them by it.
fn add_tokens(d: &mut Doc, tokens: &[(String, String)]) {
    let tokens: Vec<(&str, &str)> = tokens.iter().filter(|t| t.0.len() > 2 && t.0.starts_with("--") && !t.1.trim().is_empty()).map(|t| (&t.0[2..], t.1.trim())).collect();
    if tokens.is_empty() {
        return;
    }
    // `--color-ink` and `--color-line` are `ink` and `line` of the group `color`.
    let group = |n: &str| n.split_once('-').map(|n| n.0.to_string()).filter(|g| !g.is_empty());
    let mut count: HashMap<String, usize> = HashMap::new();
    for g in tokens.iter().filter_map(|t| group(t.0)) {
        *count.entry(g).or_default() += 1
    }
    let mut v = Variables::of(d);
    let c = v.add_collection(d, "Paper");
    for (name, value) in &tokens {
        let kind = kind_of(value, &tokens);
        let shown = match group(name).filter(|g| count[g] > 1) {
            Some(g) => format!("{g}/{}", &name[g.len() + 1..]),
            None => name.to_string(),
        };
        let id = v.add(d, c, &shown, kind, value);
        if let Some(x) = v.get_mut(&id) {
            x.wanted = format!("--{name}")
        }
    }
    v.save(d, "Open");
}
fn kind_of(value: &str, all: &[(&str, &str)]) -> VariableKind {
    let mut value = value;
    // One that names another is what the other is, however far; not one that goes round.
    for _ in 0..16 {
        let next = value.strip_prefix("var(--").and_then(|v| v.strip_suffix(')')).and_then(|n| all.iter().find(|t| t.0 == n));
        match next {
            Some(t) => value = t.1,
            None => break,
        }
    }
    match value {
        v if Rgba::parse(v).is_some() || v.starts_with("color(") || v.starts_with("color-mix(") || v.starts_with("lch(") || v.starts_with("lab(") => VariableKind::Color,
        v if number_of(v).is_some() => VariableKind::Number,
        _ => VariableKind::Text,
    }
}
