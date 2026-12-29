// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Design JSX: layers as code that people and agents write, and that code as layers again. An element is a
//! layer and its props are its look, in pixels and CSS colours; around them is JavaScript, as much of it as
//! drawing needs. Nothing here opens a window, a file or the network.
mod bind;
mod back;
pub mod component;
mod control;
mod draw;
mod help;
mod known;
mod look;
mod parts;
mod react;
mod run;
mod syntax;
mod write;

pub use bind::Bound;
pub use back::missed;
pub use component::watch;
pub use control::{Does, Part, element_of, part};
pub use draw::{Drawn, Spot, around, draw, icons_in, inside, missing};
pub use help::{Flag, Ink, Language, Offer, Tint, element_at, flags, offers, tints};
pub use look::{Css, Flow, Layer, begins, read};
pub use parts::{Alone, ControlName, Document, Parts, Roles};
pub use react::{Kid, Prop, Tag, elements};
pub use syntax::{Problem, line_of};
pub use write::{Boxes, Code, write};

/// A variable of the document, as code can name it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Token {
    pub id: String,
    pub name: String,
    /// Its custom property: `--brand-primary`.
    pub css: String,
}

/// What to tell a person or an agent who writes design JSX.
pub const GUIDE: &str = include_str!("guide.md");

/// What code draws. A layer comes before those it holds.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Drawing {
    pub layers: Vec<Layer>,
    pub roots: Vec<usize>,
}
impl Drawing {
    /// Gives the icons their drawings, those of `have` by name, and answers the names it does not have.
    pub fn dress(&mut self, have: &[(String, String)]) -> Vec<String> {
        let mut out = vec![];
        for l in self.layers.iter_mut().filter(|l| !l.icon.is_empty() && l.words.is_empty()) {
            match have.iter().find(|h| h.0 == l.icon) {
                Some(h) => l.words = h.1.clone(),
                None if !out.contains(&l.icon) => out.push(l.icon.clone()),
                None => {}
            }
        }
        out
    }
}

/// The attribute that names the icon a drawing is: `lucide:heart`.
pub fn icon_name() -> kalka_doc::Name {
    kalka_doc::Name::of("data-icon")
}
