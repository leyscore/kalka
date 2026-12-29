// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a layer's look says, as people think of it, without a window: fills, strokes, effects, layout,
//! constraints and text. Read from the CSS of the layer and of its classes, and from `data-kalka-props`
//! for what CSS has no word for; written back so that both say the same.
//!
//! Lists of paints are bottom first, as documents keep them; CSS lists the top one first.

pub mod classes;
pub mod color;
pub mod effect;
mod filter;
pub mod flow;
pub mod guides;
pub mod icon;
mod ink;
pub mod letters;
pub mod look;
pub mod paint;
pub mod props;
mod sheet;
pub mod stroke;
pub mod swell;
pub mod value;
pub mod video;

pub use color::Rgba;
pub use effect::{Effect, EffectKind};
pub use flow::{Flow, Pin, Place, Sizing, Track, Unit};
pub use letters::{Case, Extent, Letters, Measure};
pub use paint::{Blend, Fill, Kind, Scale, Stop};
pub use sheet::{Rules, Said};
pub use stroke::{Align, Cap, Join, Stroke};
pub use video::Playback;
