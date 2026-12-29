// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use std::ops::{Add, Mul, Neg, Sub};

#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub struct V3 {
    pub x: f32,
    pub y: f32,
    pub z: f32,
}
pub const fn v3(x: f32, y: f32, z: f32) -> V3 {
    V3 { x, y, z }
}
impl Add for V3 {
    type Output = V3;
    fn add(self, o: V3) -> V3 {
        v3(self.x + o.x, self.y + o.y, self.z + o.z)
    }
}
impl Sub for V3 {
    type Output = V3;
    fn sub(self, o: V3) -> V3 {
        v3(self.x - o.x, self.y - o.y, self.z - o.z)
    }
}
impl Mul<f32> for V3 {
    type Output = V3;
    fn mul(self, k: f32) -> V3 {
        v3(self.x * k, self.y * k, self.z * k)
    }
}
/// Colours: one by one.
impl Mul for V3 {
    type Output = V3;
    fn mul(self, o: V3) -> V3 {
        v3(self.x * o.x, self.y * o.y, self.z * o.z)
    }
}
impl Neg for V3 {
    type Output = V3;
    fn neg(self) -> V3 {
        self * -1.0
    }
}
impl V3 {
    pub const ZERO: V3 = v3(0.0, 0.0, 0.0);
    pub const fn all(v: f32) -> V3 {
        v3(v, v, v)
    }
    pub fn dot(self, o: V3) -> f32 {
        self.x * o.x + self.y * o.y + self.z * o.z
    }
    pub fn cross(self, o: V3) -> V3 {
        v3(self.y * o.z - self.z * o.y, self.z * o.x - self.x * o.z, self.x * o.y - self.y * o.x)
    }
    pub fn len(self) -> f32 {
        self.dot(self).sqrt()
    }
    /// One long, the same way; nothing for no way at all.
    pub fn unit(self) -> V3 {
        let l = self.len();
        if l < 1e-20 { V3::ZERO } else { self * (1.0 / l) }
    }
    pub fn mix(self, o: V3, t: f32) -> V3 {
        self + (o - self) * t
    }
    pub fn least(self, o: V3) -> V3 {
        v3(self.x.min(o.x), self.y.min(o.y), self.z.min(o.z))
    }
    pub fn most(self, o: V3) -> V3 {
        v3(self.x.max(o.x), self.y.max(o.y), self.z.max(o.z))
    }
    pub fn is_finite(self) -> bool {
        self.x.is_finite() && self.y.is_finite() && self.z.is_finite()
    }
}

/// Four columns, as glTF writes them.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct M4(pub [[f32; 4]; 4]);
impl M4 {
    pub const SAME: M4 = M4([[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]]);

    pub fn on(&self, p: V3) -> V3 {
        let m = &self.0;
        self.bend(p) + v3(m[3][0], m[3][1], m[3][2])
    }
    /// On a way, not a place.
    pub fn bend(&self, p: V3) -> V3 {
        let m = &self.0;
        v3(m[0][0] * p.x + m[1][0] * p.y + m[2][0] * p.z, m[0][1] * p.x + m[1][1] * p.y + m[2][1] * p.z, m[0][2] * p.x + m[1][2] * p.y + m[2][2] * p.z)
    }
    /// On what stands upright on a surface, whatever the scale.
    pub fn bend_normal(&self, n: V3) -> V3 {
        let c = |i: usize| v3(self.0[i][0], self.0[i][1], self.0[i][2]);
        let (a, b, d) = (c(0), c(1), c(2));
        let sign = if a.cross(b).dot(d) < 0.0 { -1.0 } else { 1.0 };
        (b.cross(d) * n.x + d.cross(a) * n.y + a.cross(b) * n.z) * sign
    }
    pub fn is_mirror(&self) -> bool {
        let c = |i: usize| v3(self.0[i][0], self.0[i][1], self.0[i][2]);
        c(0).cross(c(1)).dot(c(2)) < 0.0
    }
    pub fn placed(at: [f32; 3], turn: [f32; 4], size: [f32; 3]) -> M4 {
        let [x, y, z, w] = turn;
        let k = (x * x + y * y + z * z + w * w).sqrt().max(1e-12);
        let [x, y, z, w] = [x / k, y / k, z / k, w / k];
        let c = [
            [1.0 - 2.0 * (y * y + z * z), 2.0 * (x * y + z * w), 2.0 * (x * z - y * w)],
            [2.0 * (x * y - z * w), 1.0 - 2.0 * (x * x + z * z), 2.0 * (y * z + x * w)],
            [2.0 * (x * z + y * w), 2.0 * (y * z - x * w), 1.0 - 2.0 * (x * x + y * y)],
        ];
        let col = |i: usize| [c[i][0] * size[i], c[i][1] * size[i], c[i][2] * size[i], 0.0];
        M4([col(0), col(1), col(2), [at[0], at[1], at[2], 1.0]])
    }
    /// Degrees about each axis, as CSS counts them: `rotateX(x) rotateY(y) rotateZ(z)`, for a world whose `y`
    /// goes up.
    pub fn turned([x, y, z]: [f32; 3]) -> M4 {
        let ((sx, cx), (sy, cy), (sz, cz)) = ((-x).to_radians().sin_cos(), y.to_radians().sin_cos(), (-z).to_radians().sin_cos());
        let rx = M4([[1.0, 0.0, 0.0, 0.0], [0.0, cx, sx, 0.0], [0.0, -sx, cx, 0.0], [0.0, 0.0, 0.0, 1.0]]);
        let ry = M4([[cy, 0.0, -sy, 0.0], [0.0, 1.0, 0.0, 0.0], [sy, 0.0, cy, 0.0], [0.0, 0.0, 0.0, 1.0]]);
        let rz = M4([[cz, sz, 0.0, 0.0], [-sz, cz, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]]);
        rx * ry * rz
    }
}
impl Mul for M4 {
    type Output = M4;
    fn mul(self, o: M4) -> M4 {
        let mut m = [[0.0; 4]; 4];
        for (c, col) in m.iter_mut().enumerate() {
            for (r, v) in col.iter_mut().enumerate() {
                *v = (0..4).map(|k| self.0[k][r] * o.0[c][k]).sum()
            }
        }
        M4(m)
    }
}
