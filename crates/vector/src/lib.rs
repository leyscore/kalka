// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Geometry of the shapes a person draws. No document and no window.
mod brush;
mod faces;
mod fit;
mod join;
mod knot;
mod matrix;
mod path;
mod stroke;
mod swell;

pub use brush::{Brush, Tip, brushed};
pub use faces::{Face, faces};
pub use fit::{fit, simplify};
pub use join::{Join, Shape, join};
pub use knot::{Knot, Mirror, Spot, Thread, cut_out, join_ends, link_ends, link_picked, nearest, open_at, threads, weave};
pub use matrix::{Matrix, Pt, pt};
pub use path::{Bounds, Loop, Path, Seg, corners, inside_at};
pub use stroke::{Cap, Corner, Pen, dashed, offset, outline};
pub use swell::{Profile, Rail, Swell, Width, rails, swells, swollen};
