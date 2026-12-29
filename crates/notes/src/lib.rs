// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What people write about a design, without a window. The document keeps it as texts beside its pages, in
//! the official app's words, so that both apps read each other.
//!
//! - `thread`: a comment and its answers, pinned to a place. Undo never takes back what someone said.
//! - `ops`: what those who may only look at a shared file, and clients, do to its comments.
//! - `people`: who is mentioned, what is unread, and why it is for someone.
//! - `develop`: notes and measures for developers, and the categories of notes. Each change is a step of undo.
//! - `auto`: what the agent does once a frame is ready.
//! - `review`: where a frame stands: ready to be built, changed since, built.
//! - `links`: what developers find beside a layer.
//! - `judge`: a review by a second agent, its score and its numbered problems.
//! - `about`: arrows between screens, what a site and its pages are called, what pictures show.
//! - `takes`: versions of a request side by side, until one is kept.
//! - `memory`: what was decided, for agents not to go back on.
pub mod about;
pub mod arrows;
pub mod auto;
pub mod develop;
pub mod judge;
pub mod links;
pub mod memory;
mod ops;
mod people;
mod review;
pub mod takes;
mod thread;

pub use ops::{Op, apply_ops, ops_between, read_ops, write_ops};
pub use people::{AGENTS, Reason, mentioned, people_in, same_name};
pub use review::{Review, Status, can_have_status, mark_changed, review_of, reviews, set_status, status_targets};
pub use thread::{Anchor, Author, Message, REACTIONS, Reaction, Stand, Thread, add, change, drop, read_list, threads, write_threads};
