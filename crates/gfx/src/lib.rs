// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Drawing on the graphics card.
//!
//! A frame is a [`Scene`]: a flat list of [`Quad`]s, drawn in order in one call. Boxes, shadows and
//! lines are worked out in the shader; words and pictures are read from textures the [`Gpu`] keeps. A live
//! background ([`Ground`]) has a shader of its own, called at its place in the list.
//! Colours blend in sRGB, as a browser does, so what the official app shows is what we show.

mod atlas;
mod emoji;
mod gpu;
mod ground;
pub mod late;
mod path;
mod scene;
mod soft;
mod text;

pub use atlas::Slot;
pub use gpu::{Glimpse, Gpu, Picture};
pub use ground::{Ground, Pattern, Spot, picture_of};
pub use path::{Path, cover};
pub use scene::{Color, Line, Quad, Rect, Scene, Vision};
pub use soft::{Kept, Mark, Soft};
pub use text::{Face, Fonts, Text, Type, Words, outline_at, outline_of};
