// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Outlines turned into masks: how much of each pixel a shape covers, exactly.

/// An outline in pixels, y going down. Curves are flattened as they are added.
#[derive(Default, Clone)]
pub struct Path {
    pub(crate) lines: Vec<[f32; 4]>,
    start: (f32, f32),
    at: (f32, f32),
}

impl Path {
    pub fn move_to(&mut self, x: f32, y: f32) {
        self.close();
        self.start = (x, y);
        self.at = (x, y)
    }
    pub fn line_to(&mut self, x: f32, y: f32) {
        self.lines.push([self.at.0, self.at.1, x, y]);
        self.at = (x, y)
    }
    pub fn quad_to(&mut self, a: f32, b: f32, x: f32, y: f32) {
        let (p, q) = (self.at, (a, b));
        let bend = (p.0 - 2.0 * q.0 + x).hypot(p.1 - 2.0 * q.1 + y);
        let n = steps(bend * 0.25);
        for i in 1..=n {
            let t = i as f32 / n as f32;
            let u = 1.0 - t;
            self.line_to(u * u * p.0 + 2.0 * u * t * q.0 + t * t * x, u * u * p.1 + 2.0 * u * t * q.1 + t * t * y)
        }
    }
    pub fn curve_to(&mut self, a: f32, b: f32, c: f32, d: f32, x: f32, y: f32) {
        let p = self.at;
        let bend = (p.0 - 2.0 * a + c).hypot(p.1 - 2.0 * b + d).max((a - 2.0 * c + x).hypot(b - 2.0 * d + y));
        let n = steps(bend * 0.75);
        for i in 1..=n {
            let t = i as f32 / n as f32;
            let u = 1.0 - t;
            let (k0, k1, k2, k3) = (u * u * u, 3.0 * u * u * t, 3.0 * u * t * t, t * t * t);
            self.line_to(k0 * p.0 + k1 * a + k2 * c + k3 * x, k0 * p.1 + k1 * b + k2 * d + k3 * y)
        }
    }
    /// Adds another outline to this one.
    /// The same, that many times larger.
    pub fn scaled(&self, k: f32) -> Path {
        let two = |p: (f32, f32)| (p.0 * k, p.1 * k);
        Path { lines: self.lines.iter().map(|l| l.map(|v| v * k)).collect(), start: two(self.start), at: two(self.at) }
    }
    pub fn add(&mut self, o: Path) {
        self.close();
        self.lines.extend(o.lines)
    }
    pub fn close(&mut self) {
        if self.at != self.start {
            self.line_to(self.start.0, self.start.1)
        }
    }
    /// Left, top, right, bottom in whole pixels.
    pub fn bounds(&self) -> Option<[i32; 4]> {
        let mut b = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
        for l in &self.lines {
            b = [b[0].min(l[0]).min(l[2]), b[1].min(l[1]).min(l[3]), b[2].max(l[0]).max(l[2]), b[3].max(l[1]).max(l[3])]
        }
        (b[0] <= b[2]).then(|| [b[0].floor() as i32, b[1].floor() as i32, b[2].ceil() as i32, b[3].ceil() as i32])
    }
    /// The outline of a polyline drawn with a round pen: each segment and each joint apart, all turning
    /// the same way so that they add up.
    pub fn stroke(points: &[(f32, f32)], width: f32) -> Path {
        let mut p = Path::default();
        let r = width / 2.0;
        for s in points.windows(2) {
            let (dx, dy) = (s[1].0 - s[0].0, s[1].1 - s[0].1);
            let len = dx.hypot(dy);
            if len < 1e-4 {
                continue;
            }
            let (nx, ny) = (-dy / len * r, dx / len * r);
            p.move_to(s[0].0 + nx, s[0].1 + ny);
            p.line_to(s[0].0 - nx, s[0].1 - ny);
            p.line_to(s[1].0 - nx, s[1].1 - ny);
            p.line_to(s[1].0 + nx, s[1].1 + ny);
            p.close()
        }
        let n = steps(r).max(8) * 2;
        for c in points {
            for i in 0..n {
                let a = i as f32 / n as f32 * std::f32::consts::TAU;
                let q = (c.0 + r * a.cos(), c.1 + r * a.sin());
                if i == 0 { p.move_to(q.0, q.1) } else { p.line_to(q.0, q.1) }
            }
            p.close()
        }
        p
    }
}

/// How many lines stay within a tenth of a pixel of a curve that far from straight.
fn steps(bend: f32) -> usize {
    ((bend * 10.0).sqrt().ceil() as usize).clamp(1, 64)
}

/// The share of each pixel of a `w` × `h` box at `(x0, y0)` that the path covers, 0 to 255. What
/// turns both ways does not add up twice.
pub fn cover(path: &Path, x0: i32, y0: i32, w: usize, h: usize) -> Vec<u8> {
    // Each line leaves in a row what it adds to every pixel on its right; summing gives the share.
    let mut acc = vec![0f32; (w + 2) * h];
    let (fw, fh) = (w as f32, h as f32);
    for l in &path.lines {
        let (mut ax, mut ay, mut bx, mut by) = (l[0] - x0 as f32, l[1] - y0 as f32, l[2] - x0 as f32, l[3] - y0 as f32);
        if ay == by {
            continue;
        }
        let dir = if ay < by { 1.0 } else { -1.0 };
        if ay > by {
            (ax, ay, bx, by) = (bx, by, ax, ay)
        }
        let slope = (bx - ax) / (by - ay);
        if ay < 0.0 {
            ax -= slope * ay;
            ay = 0.0
        }
        by = by.min(fh);
        let (mut x, mut y) = (ax, ay);
        while y < by {
            let row = y as usize;
            let end = by.min(row as f32 + 1.0);
            let d = end - y;
            let next = x + slope * d;
            let line = &mut acc[row * (w + 2)..(row + 1) * (w + 2)];
            add(line, x.min(next).clamp(0.0, fw), x.max(next).clamp(0.0, fw), d * dir);
            x = next;
            y = end
        }
    }
    let mut out = vec![0u8; w * h];
    for (row, line) in out.chunks_exact_mut(w.max(1)).zip(acc.chunks_exact(w + 2)) {
        let mut sum = 0.0;
        for (o, a) in row.iter_mut().zip(line) {
            sum += a;
            *o = (sum.abs().min(1.0) * 255.0 + 0.5) as u8
        }
    }
    out
}

/// A piece of line `v` high going from `a` to `b` within one row of pixels.
fn add(line: &mut [f32], a: f32, b: f32, v: f32) {
    let i = a as usize;
    if b <= i as f32 + 1.0 {
        let right = v * ((a + b) / 2.0 - i as f32);
        line[i] += v - right;
        line[i + 1] += right;
        return;
    }
    let per = v / (b - a);
    let mut x = a;
    let mut k = i;
    while x < b {
        let end = b.min(k as f32 + 1.0);
        let part = per * (end - x);
        let right = part * ((x + end) / 2.0 - k as f32);
        line[k] += part - right;
        line[k + 1] += right;
        x = end;
        k += 1
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn square(x: f32, y: f32, s: f32) -> Path {
        let mut p = Path::default();
        p.move_to(x, y);
        p.line_to(x + s, y);
        p.line_to(x + s, y + s);
        p.line_to(x, y + s);
        p.close();
        p
    }

    #[test]
    fn half_a_pixel_is_half_covered() {
        let m = cover(&square(0.5, 0.0, 2.0), 0, 0, 3, 2);
        assert_eq!(m, [128, 255, 128, 128, 255, 128]);
    }

    #[test]
    fn a_disc_has_the_area_of_a_disc() {
        let m = cover(&Path::stroke(&[(10.0, 10.0)], 16.0), 0, 0, 20, 20);
        let area = m.iter().map(|v| *v as f32 / 255.0).sum::<f32>();
        assert!((area - 201.0).abs() < 4.0, "{area}")
    }

    #[test]
    fn what_goes_past_the_box_is_cut() {
        assert_eq!(cover(&square(-5.0, -5.0, 20.0), 0, 0, 4, 4), [255; 16])
    }
}
