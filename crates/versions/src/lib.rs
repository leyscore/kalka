// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The versions of a document, without a window.
//!
//! [`compare`] tells what two states of a document differ by, as a person would: this layer's fill, that
//! variable, a page more. [`bring`] takes some of it, or all, from one to the other in one step of undo.
//! [`compare_since`] is for two states that both went on from a third, as branches do. [`Kept`] keeps
//! states on this computer while the document is edited, and [`Git`] reaches those of its repository.
mod arrange;
mod bring;
mod facts;
mod git;
mod kept;
mod offer;
mod pair;
mod rules;

pub use arrange::{Difference, Family, Part, Section, Shelf, Shift};
pub use bring::bring;
pub use facts::{Clash, Comparison, Fact, What, compare, compare_since};
pub use git::{Commit, Git, GitError, Mark, Repo, bursts, is_remote, letter, message};
pub use kept::{Kept, KeptKind, KeptVersion};
pub use offer::{Offer, pull_request};
