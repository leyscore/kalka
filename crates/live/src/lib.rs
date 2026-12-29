// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Pages that need JavaScript. Our engine runs none: a site whose page is made by scripts, or a
//! prototype with scripts of its own, goes through the web view that comes with the system.
//!
//! That web view lives in a program apart, `kalka-page`, started for one page and ended with it. This
//! crate is the app's side: [`read`] gives it an address and reads what it sends back as data from a
//! stranger, of a limited size; [`show`] gives it a prototype to play in a window of its own. The app itself never loads a web view.
//!
//! The program reaches the internet through one door, [`gate`], which this side holds: every host is
//! resolved and checked there, so that no page and no redirect reaches this computer or its network.
pub mod address;
pub mod gate;
mod run;
mod talk;
pub mod wire;

pub use run::{Ask, Event, File, Page, Run, Show, Why, program, read, read_own, show, stay, visit};
pub use talk::{Answer, Request};
