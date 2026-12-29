// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The document. Every layer is a node of real HTML, named by a number never used twice: a node taken
//! out keeps its number, so undo only has to put it back.
//!
//! It is made for 100,000 layers: a node is about 70 bytes, attributes with the same value share it,
//! and nothing is computed before it is asked for.
//!
//! Only the functions of `edit.rs` change a document, so that undo and the list of changes stay true.

mod before;
mod edit;
mod follow;
mod form;
mod html;
mod look;
mod model;
pub mod name;
mod others;
mod style;
mod words;

pub use before::Before;
pub use edit::{Change, Cursor};
pub use follow::{Did, Follower};
pub use form::in_form_of;
pub use html::{PAGE_END, ReadPage, decode, escape_attr, escape_text, is_void};
pub use model::{Attr, Doc, Id, Kind, NONE, Node, Page, Sheet};
pub use name::Name;
pub use others::{Carry, Said};
pub use style::{Decls, decls, px, px_text, set_decl};
pub use words::{Word, WordTree, read_words};
