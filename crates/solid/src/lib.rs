// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Objects in three dimensions, for designs: read from the files that 3D apps write, made from simple shapes, and
//! turned into pictures with a clear background. Drawn by the processor, so that a picture is the same everywhere.
mod draw;
mod film;
mod gltf;
mod look;
mod math;
mod mesh;
mod moves;
mod obj;
mod read;
mod shapes;
mod smooth;
mod stl;

pub use draw::Ready;
pub use film::{Strip, film};
pub use gltf::{color_of, light_of, pack, write};
pub use look::{FASTEST, Finish, LENS, Look, Motion, SLOWEST, Of, Solid};
pub use math::{M4, V3, v3};
pub use mesh::{Mesh, Model, See, Skin, Stuff};
pub use moves::{Clip, Moves};
pub use read::{ENDS, MOST_BYTES, Trouble, read};
pub use shapes::Shape;
