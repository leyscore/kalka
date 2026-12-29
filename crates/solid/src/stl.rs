// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! STL, as numbers or as text: bare triangles, with `z` going up.
use crate::math::{V3, v3};
use crate::mesh::{Mesh, Model, Stuff};
use crate::read::{MOST_FACES, Trouble};
use crate::smooth::smooth;

pub fn read(b: &[u8]) -> Result<Model, Trouble> {
    let count = b.get(80..84).and_then(|c| c.try_into().ok()).map_or(0, u32::from_le_bytes) as usize;
    let mut at: Vec<V3> = vec![];
    // Files of numbers may start with `solid` too: their length tells.
    if count > 0 && b.len() >= 84 + count.saturating_mul(50) {
        if count > MOST_FACES {
            return Err(Trouble::TooBig);
        }
        for f in b[84..].chunks_exact(50).take(count) {
            let n = |i: usize| f32::from_le_bytes([f[i], f[i + 1], f[i + 2], f[i + 3]]);
            at.extend([12, 24, 36].map(|i| v3(n(i), n(i + 8), -n(i + 4))))
        }
    } else {
        let text = std::str::from_utf8(b).map_err(|_| Trouble::Unreadable)?;
        let mut w = text.split_whitespace();
        while let Some(k) = w.next() {
            if k == "vertex" {
                let mut n = || w.next().and_then(|v| v.parse::<f32>().ok()).ok_or(Trouble::Unreadable);
                let (x, y, z) = (n()?, n()?, n()?);
                at.push(v3(x, z, -y));
                if at.len() > MOST_FACES * 3 {
                    return Err(Trouble::TooBig);
                }
            }
        }
    }
    let faces = (0..at.len() as u32 / 3).map(|i| [i * 3, i * 3 + 1, i * 3 + 2]).collect();
    let mut m = Mesh { at, faces, ..Mesh::default() };
    smooth(&mut m);
    Ok(Model { meshes: vec![m], stuffs: vec![Stuff::default()], ..Model::default() })
}
