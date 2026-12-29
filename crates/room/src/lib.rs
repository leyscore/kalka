// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Several people in one document. Each has a whole copy, changes it at once, and tells the others what
//! changed; whoever gets the same changes, in whatever order, ends with the same document.
//!
//! [`Mirror`] finds what a person changed and writes what others did. A document is cut in small
//! values: a declaration of a style, a key of a JSON text, the place of a layer among its neighbours.
//! Each has a [`Stamp`], and the latest one stays: two people who change two things of one layer both
//! keep their change.
//!
//! [`pack`] and [`unpack`] make changes into bytes, [`wire`] is how a Kalka server passes them on.
mod change;

mod mirror;
mod parts;
mod up_to;
pub mod wire;
mod word;

pub use change::{Change, Key, Kid, Set, Stamp, Whose, is_ours, pack, unpack};
pub use up_to::UpTo;
pub use mirror::{Got, Mirror};
pub use parts::carry;
