//! HTML and CSS display engine.
#![allow(dead_code)]
mod thin;
mod tree;
mod vars;
mod anchor;
mod anim;
mod border;
mod contour;
mod bshape;
#[cfg(not(target_arch = "wasm32"))]
mod avif;
#[cfg(target_arch = "wasm32")]
mod avif {
    pub fn is_avif(_: &[u8]) -> bool {
        false
    }
    pub fn size(_: &[u8]) -> Option<(u32, u32)> {
        None
    }
    pub fn decode(_: &[u8]) -> Option<crate::photos::Pixels> {
        None
    }
}
mod boxes;
mod cascade;
mod color;
mod colr;
mod controls;
mod copy;
mod counter;
mod css;
mod dom;
mod entities;
mod flex;
mod fonts;
mod fx;
mod geom;
mod gaps;
mod grid;
mod hints;
mod hash;
mod hyph;
mod html;
mod icc;
mod inline;
mod brk;
pub mod late;
mod layout;
mod live;
mod math;
mod maths;
mod media;
mod motion;
mod page;
mod jpeg;
mod photos;
mod paint;
mod phrase;
mod props;
mod fill;
mod raster;
pub mod trace;
mod quotes;
mod read;
mod res;
mod shapes;
mod snap;
mod stroke;
mod style;
mod smil;
mod svg;
mod table;
mod text;
mod tile;
mod zoom;
pub use fonts::builtin;
pub use fonts::Seg;
pub use live::{Engine, Node, Page, Piece, STACK};
pub use paint::{Hole, Kind, Rounded};
pub use photos::{Data, photo_bytes, set_photo_budget};
pub use read::{GlyphShape as Shape, Letter, TextLine, TextRun};
#[doc(hidden)]
pub use page::{Tools, disk, shot};
#[doc(hidden)]
pub use cascade::css_text as decode_text;
// First names of these types, kept for the programs that use them
#[doc(hidden)]
pub use live::Piece as Boite;
#[doc(hidden)]
pub use paint::{Hole as Trou, Rounded as Arrondi};
#[doc(hidden)]
pub use read::{GlyphShape as Forme, Letter as Lettre, TextLine as Trait, TextRun as Ligne};
