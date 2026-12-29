// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use crate::math::{V3, v3};
use crate::moves::Moves;
use std::sync::Arc;

/// Pixels on a surface, eight bits a channel.
#[derive(Clone, Debug, PartialEq)]
pub struct Skin {
    pub w: u32,
    pub h: u32,
    pub pixels: Vec<[u8; 4]>,
}

#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub enum See {
    #[default]
    Solid,
    /// Holes where the picture is clearer than this.
    Cut(f32),
    /// Seen through.
    Clear,
}

/// What a surface is made of. Colours are in linear light.
#[derive(Clone, Debug, PartialEq)]
pub struct Stuff {
    pub color: V3,
    pub alpha: f32,
    pub metal: f32,
    pub rough: f32,
    pub glow: V3,
    /// How much light goes through, as glass.
    pub through: f32,
    pub see: See,
    /// Drawn as it is, without light.
    pub plain: bool,
    /// Places in the pictures of the model: colour, metal and roughness, bumps, glow.
    pub color_skin: Option<usize>,
    pub rough_skin: Option<usize>,
    pub bump_skin: Option<usize>,
    pub glow_skin: Option<usize>,
    pub bump: f32,
}
impl Default for Stuff {
    fn default() -> Self {
        Stuff { color: V3::all(0.8), alpha: 1.0, metal: 0.0, rough: 0.5, glow: V3::ZERO, through: 0.0, see: See::Solid, plain: false, color_skin: None, rough_skin: None, bump_skin: None, glow_skin: None, bump: 1.0 }
    }
}

#[derive(Clone, Debug, PartialEq, Default)]
pub struct Mesh {
    pub at: Vec<V3>,
    pub normals: Vec<V3>,
    /// As long as `at`, or empty.
    pub uv: Vec<[f32; 2]>,
    /// The same, colours of the corners in linear light.
    pub tints: Vec<V3>,
    pub faces: Vec<[u32; 3]>,
    pub stuff: usize,
}
impl Mesh {
    /// Gives it the normals it lacks: flat, each face with corners of its own. Then answers which corner each was.
    pub(crate) fn finish(&mut self) -> Option<Vec<u32>> {
        let n = self.at.len() as u32;
        self.faces.retain(|f| f.iter().all(|i| *i < n));
        if self.normals.len() == self.at.len() {
            return None;
        }
        let mut of = vec![];
        let was = std::mem::take(self);
        let whole = |l: usize| l == was.at.len();
        for f in &was.faces {
            let p = f.map(|i| was.at[i as usize]);
            let up = (p[1] - p[0]).cross(p[2] - p[0]).unit();
            let from = self.at.len() as u32;
            of.extend(f);
            for i in f.map(|i| i as usize) {
                self.at.push(was.at[i]);
                self.normals.push(up);
                if whole(was.uv.len()) {
                    self.uv.push(was.uv[i])
                }
                if whole(was.tints.len()) {
                    self.tints.push(was.tints[i])
                }
            }
            self.faces.push([from, from + 1, from + 2])
        }
        self.stuff = was.stuff;
        Some(of)
    }
}

/// An object. `y` goes up, `z` towards the one who looks.
#[derive(Clone, Debug, Default)]
pub struct Model {
    pub meshes: Vec<Mesh>,
    pub stuffs: Vec<Stuff>,
    pub skins: Vec<Skin>,
    /// What moves in it, when something does.
    pub moves: Option<Arc<Moves>>,
}
impl Model {
    pub fn faces(&self) -> usize {
        self.meshes.iter().map(|m| m.faces.len()).sum()
    }
    /// Moves it about its middle and scales it to be held by a ball of radius 1.
    pub fn centered(mut self) -> Option<Model> {
        let every = || self.meshes.iter().flat_map(|m| &m.at);
        let (a, b) = every().fold((V3::all(f32::MAX), V3::all(f32::MIN)), |(a, b), p| (a.least(*p), b.most(*p)));
        let mid = (a + b) * 0.5;
        let far = every().map(|p| (*p - mid).len()).fold(0.0, f32::max);
        if !(far.is_finite() && far > 0.0 && mid.is_finite()) {
            return None;
        }
        let k = 1.0 / far;
        for p in self.meshes.iter_mut().flat_map(|m| &mut m.at) {
            *p = (*p - mid) * k
        }
        Some(self)
    }
    /// How wide, high and deep it is.
    pub fn size(&self) -> V3 {
        let (a, b) = self.meshes.iter().flat_map(|m| &m.at).fold((V3::all(f32::MAX), V3::all(f32::MIN)), |(a, b), p| (a.least(*p), b.most(*p)));
        if a.x > b.x { v3(0.0, 0.0, 0.0) } else { b - a }
    }
}

/// A channel of a colour as pictures write it, in linear light.
pub fn linear(v: f32) -> f32 {
    if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
}
pub fn shown(v: f32) -> f32 {
    if v <= 0.0031308 { v * 12.92 } else { 1.055 * v.powf(1.0 / 2.4) - 0.055 }
}
