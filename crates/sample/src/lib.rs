// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Believable content for a design. [`kind_of`] says what a text holds, [`fill`] puts examples of the same
//! kind in its place, and [`rows`] the person's own data. Labels, such as a button's, are left alone.
mod day;
mod dice;
mod examples;
mod fill;
mod kind;
mod number;
pub mod rows;
mod slots;

pub use fill::{By, Scenario, fill};
pub use kind::{Kind, kind_of};
