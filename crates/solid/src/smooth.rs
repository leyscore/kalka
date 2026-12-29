// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use crate::math::V3;
use crate::mesh::Mesh;
use std::collections::HashMap;

/// Faces that meet by less than this are one round surface, the others an edge.
const EDGE: f32 = 0.82;

/// Normals for a surface that has none: round where it bends a little, sharp at its edges.
pub fn smooth(m: &mut Mesh) {
    m.normals.clear();
    // Every corner on its own, with the normal of its face.
    m.finish();
    let key = |p: V3| [p.x, p.y, p.z].map(|v| (v + 0.0).to_bits());
    let mut meet: HashMap<[u32; 3], Vec<u32>> = HashMap::new();
    for (i, p) in m.at.iter().enumerate() {
        meet.entry(key(*p)).or_default().push(i as u32)
    }
    let flat = m.normals.clone();
    let big: Vec<f32> = m.at.chunks_exact(3).map(|c| (c[1] - c[0]).cross(c[2] - c[0]).len()).collect();
    for all in meet.values() {
        for i in all {
            let own = flat[*i as usize];
            // A point where thousands meet would take as many squared.
            let near = all.iter().take(64).map(|j| *j as usize).filter(|j| flat[*j].dot(own) > EDGE);
            let sum = near.fold(own * 1e-12, |s, j| s + flat[j] * big[j / 3]).unit();
            m.normals[*i as usize] = if sum == V3::ZERO { own } else { sum }
        }
    }
}
