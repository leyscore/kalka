// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The other ways to show a design: layers as lines, and the pixels an export has. Only the canvas
//! changes: exports stay as the design is.
use crate::page::LAYER;
use kalka_doc::{Doc, Id};
use kalka_shade::Shade;
use std::fmt::Write;
use std::sync::Arc;

#[derive(Clone, PartialEq, Debug, Default)]
pub struct Look {
    pub outlines: Option<Outlines>,
    /// How many pixels a CSS pixel has at most: past it the picture is enlarged without smoothing.
    pub pixels: Option<f32>,
    pub as_if: AsIf,
    /// Live backgrounds stay at their first moment: the person wants fewer animations.
    pub calm: bool,
    /// The live background a layer that has one is shown with, instead of its own.
    pub tried: Option<(Id, Shade)>,
    /// The font some texts are shown in, instead of their own.
    pub font: Option<TriedFont>,
}

/// A font under the pointer in a list, on the texts that would take it.
#[derive(Clone, Debug)]
pub struct TriedFont {
    pub of: Vec<Id>,
    /// What is in these texts takes it too.
    pub all: bool,
    /// As CSS says it.
    pub family: String,
    /// The font itself, when neither the document nor the computer has it.
    pub file: Option<Arc<Vec<u8>>>,
}
impl PartialEq for TriedFont {
    fn eq(&self, o: &TriedFont) -> bool {
        self.of == o.of && self.all == o.all && self.family == o.family && self.file.is_some() == o.file.is_some()
    }
}
impl TriedFont {
    /// `n` tells one file from the next: the engine keeps those it read.
    pub(crate) fn sheet(&self, n: u64) -> String {
        let mut out = String::new();
        let family = if self.file.is_some() {
            let _ = write!(out, "@font-face{{font-family:\"{TRIED}{n}\";src:url(\"../{TRIED}{n}\")}}");
            format!("\"{TRIED}{n}\"")
        } else {
            self.family.clone()
        };
        for id in &self.of {
            let _ = write!(out, "[{LAYER}=\"{id}\"]{{font-family:{family}!important}}");
            if self.all {
                let _ = write!(out, "[{LAYER}=\"{id}\"] *{{font-family:{family}!important}}");
            }
        }
        out
    }
}
/// The file of a font that is tried, with a number after it.
pub(crate) const TRIED: &str = "kalka-tried-";

/// Elements as they are once something happened to them. Only the canvas shows it: nothing did.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct AsIf {
    /// Dialogs, details and popovers drawn open though the page starts with them closed.
    pub open: Vec<Id>,
    /// What happens to an element: `hover`, `active`, `focus-visible`. For the rules in the artboard.
    pub on: Vec<(Id, String)>,
    /// An artboard in a window of another width than its own.
    pub wide: Option<(Id, f32)>,
}

impl AsIf {
    /// The part of it that is about an artboard.
    pub(crate) fn within(&self, d: &Doc, board: Id) -> AsIf {
        let mine = |i: Id| d.artboard_of(i) == Some(board);
        AsIf { open: self.open.iter().copied().filter(|i| mine(*i)).collect(), on: self.on.iter().filter(|o| mine(o.0)).cloned().collect(), wide: self.wide.filter(|w| w.0 == board) }
    }
    pub(crate) fn attrs(&self, id: Id, tag: &str, out: &mut String) {
        for (_, what) in self.on.iter().filter(|o| o.0 == id) {
            let _ = write!(out, " {ON}{what}");
        }
        if self.open.contains(&id) && matches!(tag, "dialog" | "details") {
            out.push_str(" open")
        }
    }
}
/// Marks an element something is as if it happened to.
const ON: &str = "data-on-";
/// A stylesheet whose `:hover` are the elements that are as if the pointer was there: see `AsIf`.
pub fn as_if_sheet(css: &str) -> String {
    let (mut out, mut rest) = (String::with_capacity(css.len()), css);
    while let Some(at) = rest.find(':') {
        let name = &rest[at + 1..];
        let end = name.find(|c: char| !c.is_ascii_alphabetic() && c != '-').unwrap_or(name.len());
        // `a::before` and `color:red` are no states, nor is what `@media (hover:hover)` asks for.
        let asked = rest[..at].ends_with("(hover") || rest[..at].ends_with("(any-hover");
        let state = (!asked && matches!(&name[..end], "hover" | "active" | "focus" | "focus-visible" | "focus-within")).then(|| &name[..end]);
        out.push_str(&rest[..at]);
        match state {
            Some(s) => out.push_str(&format!("[{ON}{s}]")),
            None => out.push_str(&rest[at..at + 1 + end]),
        }
        rest = &name[end..]
    }
    out + rest
}

/// Layers as lines one pixel of the screen wide.
#[derive(Clone, PartialEq, Debug)]
pub struct Outlines {
    /// These layers and what they hold; `None` for all.
    pub of: Option<Vec<Id>>,
    /// Lines are white on a dark page.
    pub white: bool,
    /// The boxes of texts too, not only their letters.
    pub bounds: bool,
    /// Finds where hidden layers would stand: see `Canvas::unseen`.
    pub hidden: bool,
}

impl Outlines {
    /// It changes something on an artboard that holds these of its layers.
    pub(crate) fn concerns(&self, holds: impl Fn(Id) -> bool) -> bool {
        self.of.as_ref().is_none_or(|v| v.iter().any(|i| holds(*i)))
    }

    /// The style sheet for a page drawn with `scale` pixels for one of CSS.
    pub(crate) fn sheet(&self, scale: f32) -> String {
        let (w, line) = (format!("{}px", 1.0 / scale), if self.white { "#fff" } else { "#000" });
        // The layers, and with them the pieces that are no layers.
        let (layers, all) = match &self.of {
            None => (format!("[{LAYER}]"), format!("[{LAYER}],[{LAYER}] *")),
            Some(v) => {
                let (mut l, mut a) = (String::new(), String::new());
                for id in v {
                    let one = format!("[{LAYER}=\"{id}\"]");
                    let _ = write!(l, "{one},{one} [{LAYER}],");
                    let _ = write!(a, "{one},{one} *,");
                }
                (l.trim_end_matches(',').to_string(), a.trim_end_matches(',').to_string())
            }
        };
        if layers.is_empty() {
            return String::new();
        }
        let mut out = format!(
            ":is({layers}){{outline:{w} solid {line}!important;outline-offset:-{w}!important}}\
            :is({all}){{background:none!important;box-shadow:none!important;filter:none!important;backdrop-filter:none!important;mix-blend-mode:normal!important;opacity:1!important;text-shadow:none!important;border-color:transparent!important;border-image:none!important;mask:none!important;-kalka-mask:none!important;color:transparent!important;-webkit-text-stroke:{w} {line}!important;text-decoration-color:{line}!important}}\
            :is({layers}) :is(path,rect,circle,ellipse,line,polyline,polygon,text,use){{fill:none!important;stroke:{line}!important;stroke-width:{w}!important;vector-effect:non-scaling-stroke!important}}\
            :is({layers}):is(img,video){{object-position:-100000px -100000px!important}}"
        );
        if !self.bounds {
            let _ = write!(out, ":is({layers})[{LETTERS}]{{outline:none!important}}");
        }
        out
    }
}

/// Marks a layer that holds only text, while outlines show.
pub(crate) const LETTERS: &str = "data-t";
