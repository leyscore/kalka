// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Files of objects, as anyone may have made them: nothing in them is trusted.
use crate::mesh::{Model, Skin};
use crate::{gltf, obj, stl};
use std::io::Cursor;

/// Why a file is not an object one can place.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Trouble {
    /// Not one of the kinds read here, or broken.
    Unreadable,
    /// Too heavy to be turned by hand.
    TooBig,
    /// Its points are packed in a way that is not read here (Draco, meshopt).
    Packed,
    /// A file that it needs, by name, is not beside it.
    Missing(String),
    /// Nothing in it has a surface.
    Empty,
}

pub const MOST_BYTES: usize = 200 << 20;
pub const MOST_FACES: usize = 3_000_000;
/// The longest side a picture on a surface keeps.
const MOST_SKIN: u32 = 2048;
/// The ends of the names of the files read here.
pub const ENDS: [&str; 4] = ["glb", "gltf", "obj", "stl"];

/// What a file holds, centred. `beside` gives the files it names, which lie next to it.
pub fn read(name: &str, bytes: &[u8], beside: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<Model, Trouble> {
    if bytes.len() > MOST_BYTES {
        return Err(Trouble::TooBig);
    }
    let end = name.rsplit('.').next().unwrap_or_default().to_ascii_lowercase();
    let mut m = if bytes.starts_with(b"glTF") || end == "gltf" {
        gltf::read(bytes, beside)?
    } else {
        match end.as_str() {
            "obj" => obj::read(bytes, beside)?,
            "stl" => stl::read(bytes)?,
            _ => return Err(Trouble::Unreadable),
        }
    };
    m.meshes.retain(|m| !m.faces.is_empty());
    if m.meshes.is_empty() {
        return Err(Trouble::Empty);
    }
    if m.meshes.iter().flat_map(|m| &m.at).any(|p| !p.is_finite()) {
        return Err(Trouble::Unreadable);
    }
    m.centered().ok_or(Trouble::Empty)
}

pub(crate) fn skin(bytes: &[u8]) -> Option<Skin> {
    let mut r = image::ImageReader::new(Cursor::new(bytes)).with_guessed_format().ok()?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(16384);
    limits.max_image_height = Some(16384);
    limits.max_alloc = Some(1 << 30);
    r.limits(limits);
    let mut p = r.decode().ok()?;
    if p.width().max(p.height()) > MOST_SKIN {
        p = p.resize(MOST_SKIN, MOST_SKIN, image::imageops::FilterType::Triangle)
    }
    let p = p.into_rgba8();
    let (w, h) = p.dimensions();
    (w > 0 && h > 0).then(|| Skin { w, h, pixels: p.pixels().map(|p| p.0).collect() })
}
