// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use crate::math::{V3, v3};
use crate::mesh::{Mesh, Model, Stuff};
use std::f32::consts::{PI, TAU};

/// The shapes one starts from.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Shape {
    Cube,
    Sphere,
    Cylinder,
    Cone,
    Ring,
    Capsule,
    Pyramid,
    Knot,
}
impl Shape {
    pub const ALL: [Shape; 8] = [Shape::Cube, Shape::Sphere, Shape::Cylinder, Shape::Cone, Shape::Ring, Shape::Capsule, Shape::Pyramid, Shape::Knot];
    /// As documents write it.
    pub fn name(self) -> &'static str {
        ["cube", "sphere", "cylinder", "cone", "ring", "capsule", "pyramid", "knot"][self as usize]
    }
    pub fn label(self) -> &'static str {
        ["Cube", "Sphere", "Cylinder", "Cone", "Ring", "Capsule", "Pyramid", "Knot"][self as usize]
    }
    pub fn of(name: &str) -> Option<Shape> {
        Shape::ALL.into_iter().find(|s| s.name() == name)
    }
    pub fn model(self) -> Model {
        let mesh = match self {
            Shape::Cube => cube(0.12),
            Shape::Sphere => lathe(&arc(0.0, 0.0, 1.0, -90.0, 90.0, 48)),
            Shape::Cylinder => lathe(&chain(&[&[Turn::flat(0.0, -1.0, 0.0, -1.0)], &bend(0.7, -0.92, -90.0, 0.0), &bend(0.7, 0.92, 0.0, 90.0), &[Turn::flat(0.0, 1.0, 0.0, 1.0)]])),
            Shape::Cone => {
                // The side leans by the angle whose tangent is half of its height.
                let lean = (0.86f32 / 1.7).atan().to_degrees();
                lathe(&chain(&[&[Turn::flat(0.0, -0.93, 0.0, -1.0)], &bend(0.8, -0.85, -90.0, lean), &bend(0.0, 0.85, lean, 90.0)]))
            }
            Shape::Ring => lathe(&arc(0.72, 0.0, 0.3, -180.0, 180.0, 40)),
            Shape::Capsule => lathe(&chain(&[&arc(0.0, -0.55, 0.5, -90.0, 0.0, 20), &arc(0.0, 0.55, 0.5, 0.0, 90.0, 20)])),
            Shape::Pyramid => pyramid(),
            Shape::Knot => knot(),
        };
        Model { meshes: vec![mesh], stuffs: vec![Stuff { rough: 0.35, ..Stuff::default() }], ..Model::default() }.centered().unwrap_or_default()
    }
}

/// A point of a line turned about the upright axis, and which way the surface faces there.
#[derive(Clone, Copy)]
struct Turn {
    r: f32,
    y: f32,
    nr: f32,
    ny: f32,
}
impl Turn {
    fn flat(r: f32, y: f32, nr: f32, ny: f32) -> Turn {
        Turn { r, y, nr, ny }
    }
}
fn arc(r: f32, y: f32, radius: f32, from: f32, to: f32, n: usize) -> Vec<Turn> {
    (0..=n)
        .map(|i| {
            let (s, c) = (from + (to - from) * i as f32 / n as f32).to_radians().sin_cos();
            Turn { r: (r + c * radius).max(0.0), y: y + s * radius, nr: c, ny: s }
        })
        .collect()
}
/// A soft edge.
fn bend(r: f32, y: f32, from: f32, to: f32) -> Vec<Turn> {
    arc(r, y, 0.08, from, to, 8)
}
fn chain(parts: &[&[Turn]]) -> Vec<Turn> {
    parts.concat()
}
fn lathe(line: &[Turn]) -> Mesh {
    const ROUND: usize = 96;
    let mut m = Mesh::default();
    for i in 0..=ROUND {
        let (s, c) = (i as f32 / ROUND as f32 * TAU).sin_cos();
        for (j, t) in line.iter().enumerate() {
            m.at.push(v3(s * t.r, t.y, c * t.r));
            m.normals.push(v3(s * t.nr, t.ny, c * t.nr));
            m.uv.push([i as f32 / ROUND as f32, 1.0 - j as f32 / (line.len() - 1) as f32])
        }
    }
    let n = line.len() as u32;
    for i in 0..ROUND as u32 {
        for j in 0..n - 1 {
            let (a, b) = (i * n + j, (i + 1) * n + j);
            m.faces.extend([[a, b, b + 1], [a, b + 1, a + 1]])
        }
    }
    m
}
/// With edges as round as `soft`.
fn cube(soft: f32) -> Mesh {
    const N: u32 = 24;
    let mut m = Mesh::default();
    let ways = [v3(1.0, 0.0, 0.0), v3(-1.0, 0.0, 0.0), v3(0.0, 1.0, 0.0), v3(0.0, -1.0, 0.0), v3(0.0, 0.0, 1.0), v3(0.0, 0.0, -1.0)];
    for up in ways {
        let side = if up.y.abs() > 0.5 { v3(1.0, 0.0, 0.0) } else { v3(0.0, 1.0, 0.0).cross(up) };
        let over = up.cross(side);
        let from = m.at.len() as u32;
        for i in 0..=N {
            for j in 0..=N {
                // More steps where it bends.
                let t = |k: u32| {
                    let (k, half) = (k as f32 - N as f32 / 2.0, N as f32 / 2.0);
                    let bent = half - 1.0;
                    if k.abs() <= 1.0 { k * (1.0 - soft) } else { k.signum() * ((1.0 - soft) + soft * ((k.abs() - 1.0) / bent * PI / 4.0).tan()) }
                };
                let p = up + side * t(i) + over * t(j);
                let core = v3(p.x.clamp(soft - 1.0, 1.0 - soft), p.y.clamp(soft - 1.0, 1.0 - soft), p.z.clamp(soft - 1.0, 1.0 - soft));
                let n = (p - core).unit();
                m.at.push(core + n * soft);
                m.normals.push(n);
                m.uv.push([i as f32 / N as f32, 1.0 - j as f32 / N as f32])
            }
        }
        for i in 0..N {
            for j in 0..N {
                let a = from + i * (N + 1) + j;
                let b = a + N + 1;
                m.faces.extend([[a, b, b + 1], [a, b + 1, a + 1]])
            }
        }
    }
    m
}
fn pyramid() -> Mesh {
    let top = v3(0.0, 0.8, 0.0);
    let c = [v3(-0.8, -0.6, 0.8), v3(0.8, -0.6, 0.8), v3(0.8, -0.6, -0.8), v3(-0.8, -0.6, -0.8)];
    let mut m = Mesh { at: vec![top, c[0], c[1], c[2], c[3]], ..Mesh::default() };
    m.faces = vec![[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 1], [1, 4, 3], [1, 3, 2]];
    m.finish();
    m
}
fn knot() -> Mesh {
    const LONG: usize = 360;
    const ROUND: usize = 28;
    let at = |t: f32| {
        let r = 0.62 + 0.26 * (3.0 * t).cos();
        v3(r * (2.0 * t).cos(), r * (2.0 * t).sin(), 0.32 * (3.0 * t).sin())
    };
    let mut m = Mesh::default();
    for i in 0..=LONG {
        let t = i as f32 / LONG as f32 * TAU;
        let p = at(t);
        let along = (at(t + 0.002) - at(t - 0.002)).unit();
        // Away from the axis: it never lies along the way.
        let out = v3(p.x, p.y, 0.0).unit();
        let side = along.cross(out).unit();
        let out = side.cross(along);
        for j in 0..=ROUND {
            let (s, c) = (j as f32 / ROUND as f32 * TAU).sin_cos();
            let n: V3 = out * c + side * s;
            m.at.push(p + n * 0.17);
            m.normals.push(n);
            m.uv.push([i as f32 / LONG as f32 * 8.0, j as f32 / ROUND as f32])
        }
    }
    let n = ROUND as u32 + 1;
    for i in 0..LONG as u32 {
        for j in 0..ROUND as u32 {
            let (a, b) = (i * n + j, (i + 1) * n + j);
            m.faces.extend([[a, a + 1, b + 1], [a, b + 1, b]])
        }
    }
    m
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn faces_look_outwards() {
        for s in Shape::ALL {
            let m = &s.model().meshes[0];
            assert!(m.normals.iter().all(|n| (n.len() - 1.0).abs() < 0.01), "{s:?}");
            let bad = m.faces.iter().filter(|f| {
                let [a, b, c] = f.map(|i| m.at[i as usize]);
                let up = (b - a).cross(c - a);
                up.len() > 1e-9 && up.dot(f.iter().map(|i| m.normals[*i as usize]).fold(V3::ZERO, |a, b| a + b)) <= 0.0
            });
            assert_eq!(bad.count(), 0, "{s:?}");
            assert_eq!(Shape::of(s.name()), Some(s))
        }
    }
}
