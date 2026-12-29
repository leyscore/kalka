// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What moves in a file: its parts, the bones of its characters, and the shapes its surfaces go between.
use crate::math::{M4, V3};

/// Where a part is in the one that holds it.
#[derive(Clone, Copy, Debug)]
pub(crate) enum Put {
    Fixed(M4),
    Parts([f32; 3], [f32; 4], [f32; 3]),
}
impl Put {
    fn place(&self) -> M4 {
        match self {
            Put::Fixed(m) => *m,
            Put::Parts(at, turn, size) => M4::placed(*at, *turn, *size),
        }
    }
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum What {
    At,
    Turn,
    Size,
    Shapes,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum How {
    Straight,
    Steps,
    Curve,
}
/// What one number, or a few, of one part become.
#[derive(Clone, Debug)]
pub(crate) struct Track {
    pub node: usize,
    pub what: What,
    pub how: How,
    pub times: Vec<f32>,
    pub values: Vec<f32>,
    /// How many numbers go together.
    pub wide: usize,
}
impl Track {
    fn at(&self, t: f32, out: &mut [f32]) {
        let n = self.wide;
        // A curve has, for each key, how it comes, its value and how it leaves.
        let (step, mid) = if self.how == How::Curve { (n * 3, n) } else { (n, 0) };
        let key = |i: usize| &self.values[i * step + mid..][..n];
        let next = self.times.partition_point(|v| *v <= t);
        if next == 0 || next == self.times.len() {
            return out.copy_from_slice(key(next.saturating_sub(1)));
        }
        let (i, j) = (next - 1, next);
        let long = self.times[j] - self.times[i];
        let u = ((t - self.times[i]) / long.max(1e-9)).clamp(0.0, 1.0);
        let (a, b) = (key(i), key(j));
        match self.how {
            How::Steps => out.copy_from_slice(a),
            How::Straight => {
                // A turn goes the short way.
                let short = if self.what == What::Turn && a.iter().zip(b).map(|(a, b)| a * b).sum::<f32>() < 0.0 { -1.0 } else { 1.0 };
                let (ka, kb) = if self.what == What::Turn { round(a, b, u) } else { (1.0 - u, u) };
                out.iter_mut().zip(a.iter().zip(b)).for_each(|(o, (a, b))| *o = a * ka + b * short * kb)
            }
            How::Curve => {
                let (leaves, comes) = (&self.values[i * step + 2 * n..][..n], &self.values[j * step..][..n]);
                let (u2, u3) = (u * u, u * u * u);
                for (k, o) in out.iter_mut().enumerate() {
                    *o = (2.0 * u3 - 3.0 * u2 + 1.0) * a[k] + long * (u3 - 2.0 * u2 + u) * leaves[k] + (3.0 * u2 - 2.0 * u3) * b[k] + long * (u3 - u2) * comes[k]
                }
            }
        }
    }
}
/// How much of each end is in a turn between the two, at an even pace.
fn round(a: &[f32], b: &[f32], u: f32) -> (f32, f32) {
    let near = a.iter().zip(b).map(|(a, b)| a * b).sum::<f32>().abs();
    if near.is_nan() || near >= 0.9995 {
        return (1.0 - u, u);
    }
    let angle = near.acos();
    let s = angle.sin();
    (((1.0 - u) * angle).sin() / s, (u * angle).sin() / s)
}

/// One animation of a file.
#[derive(Clone, Debug)]
pub struct Clip {
    pub name: String,
    /// In seconds.
    pub long: f32,
    pub(crate) tracks: Vec<Track>,
}
/// A surface before anything moved it.
#[derive(Clone, Debug, Default)]
pub(crate) struct Part {
    pub node: usize,
    pub skin: Option<usize>,
    pub at: Vec<V3>,
    pub normals: Vec<V3>,
    /// The four bones that hold each point, and how much each does.
    pub hold: Vec<([u16; 4], [f32; 4])>,
    /// What each shape adds to its points and to its normals.
    pub shapes: Vec<(Vec<V3>, Vec<V3>)>,
}
impl Part {
    /// Its surface was cut up: each point now comes from one of those before.
    pub fn follow(&mut self, from: &[u32]) {
        fn take<T: Copy>(v: &mut Vec<T>, from: &[u32]) {
            if !v.is_empty() {
                *v = from.iter().map(|i| v[*i as usize]).collect()
            }
        }
        take(&mut self.hold, from);
        for (a, n) in &mut self.shapes {
            take(a, from);
            n.clear()
        }
    }
}
#[derive(Clone, Debug, Default)]
pub struct Moves {
    pub(crate) puts: Vec<Put>,
    /// The shapes each part starts with.
    pub(crate) weights: Vec<Vec<f32>>,
    /// Those that are seen, whoever holds another before it.
    pub(crate) order: Vec<(usize, Option<usize>)>,
    pub(crate) bones: Vec<Vec<(usize, M4)>>,
    pub(crate) parts: Vec<Part>,
    pub clips: Vec<Clip>,
}
/// Where the points of a surface are, and what stands upright on it there.
pub(crate) type Posed = (Vec<V3>, Vec<V3>);

impl Moves {
    fn nodes(&self, clip: Option<(usize, f32)>) -> (Vec<M4>, Vec<Vec<f32>>) {
        let (mut puts, mut weights) = (self.puts.clone(), self.weights.clone());
        if let Some((c, t)) = clip.and_then(|(c, t)| Some((self.clips.get(c)?, t))) {
            for k in &c.tracks {
                if k.what == What::Shapes {
                    if let Some(w) = weights.get_mut(k.node) {
                        w.resize(k.wide, 0.0);
                        k.at(t, w)
                    }
                    continue;
                }
                let Some(Put::Parts(at, turn, size)) = puts.get_mut(k.node) else { continue };
                match k.what {
                    What::At => k.at(t, at),
                    What::Turn => k.at(t, turn),
                    _ => k.at(t, size),
                }
            }
        }
        let mut all = vec![M4::SAME; puts.len()];
        for (i, up) in &self.order {
            let here = puts[*i].place();
            all[*i] = up.map_or(here, |u| all[u] * here)
        }
        (all, weights)
    }
    /// Its surfaces at a moment of an animation, in seconds, or at rest.
    pub(crate) fn pose(&self, clip: Option<(usize, f32)>) -> Vec<Posed> {
        self.every(clip, 1)
    }
    fn every(&self, clip: Option<(usize, f32)>, step: usize) -> Vec<Posed> {
        let (nodes, weights) = self.nodes(clip);
        let bones: Vec<Vec<M4>> = self.bones.iter().map(|b| b.iter().map(|(j, back)| nodes.get(*j).copied().unwrap_or(M4::SAME) * *back).collect()).collect();
        self.parts.iter().map(|p| p.pose(&nodes, &weights, &bones, step)).collect()
    }
    /// Whether a surface is seen from behind once its part is placed, at rest.
    pub(crate) fn mirrors(&self) -> Vec<bool> {
        let (nodes, _) = self.nodes(None);
        self.parts.iter().map(|p| p.hold.is_empty() && nodes.get(p.node).is_some_and(M4::is_mirror)).collect()
    }
    /// The middle of all it goes through, and how far it reaches from there.
    pub(crate) fn bounds(&self, clip: Option<usize>) -> Option<(V3, f32)> {
        let many: usize = self.parts.iter().map(|p| p.at.len()).sum();
        // At rest, every point. In motion, enough of them.
        let (step, times) = match clip.and_then(|c| Some((c, self.clips.get(c)?.long))) {
            Some((c, long)) => (many.div_ceil(6000).max(1), (0..=32).map(|i| Some((c, long * i as f32 / 32.0))).collect()),
            None => (1, vec![None]),
        };
        let all: Vec<V3> = times.into_iter().flat_map(|t| self.every(t, step)).flat_map(|p| p.0).collect();
        let (a, b) = all.iter().fold((V3::all(f32::MAX), V3::all(f32::MIN)), |(a, b), p| (a.least(*p), b.most(*p)));
        let mid = (a + b) * 0.5;
        let far = all.iter().map(|p| (*p - mid).len()).fold(0.0, f32::max);
        // What was not looked at may go a little further.
        let far = if clip.is_some() { far * 1.03 } else { far };
        (far.is_finite() && far > 0.0 && mid.is_finite()).then_some((mid, far))
    }
}
impl Part {
    fn pose(&self, nodes: &[M4], weights: &[Vec<f32>], bones: &[Vec<M4>], step: usize) -> Posed {
        let here = nodes.get(self.node).copied().unwrap_or(M4::SAME);
        let by = weights.get(self.node).map_or(&[][..], Vec::as_slice);
        let shapes: Vec<_> = self.shapes.iter().zip(by).filter(|s| *s.1 != 0.0).collect();
        let bones = self.skin.and_then(|s| bones.get(s)).filter(|_| !self.hold.is_empty());
        let still = bones.is_none() && shapes.is_empty();
        let (mut at, mut normals) = (Vec::with_capacity(self.at.len() / step + 1), Vec::with_capacity(self.at.len() / step + 1));
        for i in (0..self.at.len()).step_by(step) {
            let (mut p, mut n) = (self.at[i], self.normals[i]);
            if still {
                at.push(here.on(p));
                normals.push(here.bend_normal(n).unit());
                continue;
            }
            for ((a, b), w) in &shapes {
                p = a.get(i).map_or(p, |d| p + *d * **w);
                n = b.get(i).map_or(n, |d| n + *d * **w)
            }
            let Some(bones) = bones else {
                at.push(here.on(p));
                normals.push(here.bend_normal(n).unit());
                continue;
            };
            let (who, by) = &self.hold[i];
            let (mut to, mut up, mut sum) = (V3::ZERO, V3::ZERO, 0.0);
            for (j, w) in who.iter().zip(by) {
                let Some(b) = bones.get(*j as usize).filter(|_| *w > 0.0) else { continue };
                to = to + b.on(p) * *w;
                up = up + b.bend_normal(n).unit() * *w;
                sum += w
            }
            at.push(if sum > 0.0 { to * (1.0 / sum) } else { p });
            normals.push(if sum > 0.0 { up.unit() } else { n })
        }
        (at, normals)
    }
}
