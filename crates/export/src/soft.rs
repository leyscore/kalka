// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Soft shadows as pictures, for files that have no blur of their own.
use crate::ground::Rect;
use crate::scene::plain;
use moteur::Seg;

/// How much of a colour each pixel has, over a part of the page.
pub(crate) struct Soft {
    pub rect: Rect,
    pub w: usize,
    pub h: usize,
    pub alpha: Vec<u8>,
}

/// The inside of an outline, blurred as CSS does: `blur` is two deviations. `inside_out` for all around it
/// instead, as far as `area`.
pub(crate) fn soft(path: &[Seg], area: Rect, blur: f32, inside_out: bool) -> Option<Soft> {
    let by = blur / 2.0;
    // Four pixels a deviation look smooth once enlarged.
    let mut z = (4.0 / by.max(0.1)).min(2.0);
    let pixels = |z: f32| ((area[2] * z).ceil(), (area[3] * z).ceil());
    let (w, h) = pixels(z);
    if !(area[2] > 0.0 && area[3] > 0.0 && w.is_finite() && h.is_finite()) {
        return None;
    }
    if w * h > 4e6 {
        z *= (4e6 / (w * h)).sqrt()
    }
    let (w, h) = pixels(z);
    let (w, h) = (w as usize, h as usize);
    let mut a = coverage(path, area, z, w, h);
    if inside_out {
        a.iter_mut().for_each(|v| *v = 1.0 - *v)
    }
    let edge = if inside_out { 1.0 } else { 0.0 };
    let kernel = bell(by * z);
    let mut b = vec![0.0; a.len()];
    // Across, then down: turning the picture between the two keeps each pass along memory.
    spread(&a, w, h, &kernel, edge, &mut b);
    let mut c = vec![0.0; a.len()];
    spread(&b, h, w, &kernel, edge, &mut c);
    Some(Soft { rect: [area[0], area[1], w as f32 / z, h as f32 / z], w, h, alpha: c.iter().map(|v| (v * 255.0).round().clamp(0.0, 255.0) as u8).collect() })
}

/// Half of a bell curve, from its middle.
fn bell(by: f32) -> Vec<f32> {
    let n = (by * 3.0).ceil().max(0.0) as usize;
    let mut out: Vec<f32> = (0..=n).map(|i| if by <= 0.0 { 1.0 } else { (-((i * i) as f32) / (2.0 * by * by)).exp() }).collect();
    let all = out[0] + out[1..].iter().sum::<f32>() * 2.0;
    out.iter_mut().for_each(|v| *v /= all);
    out
}
/// Blurs the rows of `a` and writes them as the columns of `out`.
fn spread(a: &[f32], w: usize, h: usize, kernel: &[f32], edge: f32, out: &mut [f32]) {
    for y in 0..h {
        let row = &a[y * w..(y + 1) * w];
        for x in 0..w {
            let mut sum = row[x] * kernel[0];
            for (i, k) in kernel.iter().enumerate().skip(1) {
                let left = if x >= i { row[x - i] } else { edge };
                sum += k * (left + row.get(x + i).copied().unwrap_or(edge))
            }
            out[x * h + y] = sum
        }
    }
}

/// The lines of an outline, curves cut so that they are no further than `off` from themselves.
fn flat(path: &[Seg], off: f32) -> Vec<[[f32; 2]; 2]> {
    let mut out = vec![];
    let (mut at, mut start) = ([0.0, 0.0], [0.0, 0.0]);
    let mut curve = |a: [f32; 2], b: [f32; 2], c: [f32; 2], d: [f32; 2]| {
        let bend = (a[0] - 2.0 * b[0] + c[0]).hypot(a[1] - 2.0 * b[1] + c[1]).max((b[0] - 2.0 * c[0] + d[0]).hypot(b[1] - 2.0 * c[1] + d[1]));
        let n = (0.75 * bend / off).sqrt().ceil().clamp(1.0, 64.0);
        let mut last = a;
        for i in 1..=n as usize {
            let t = i as f32 / n;
            let u = 1.0 - t;
            let p = std::array::from_fn(|k| u * u * u * a[k] + 3.0 * u * u * t * b[k] + 3.0 * u * t * t * c[k] + t * t * t * d[k]);
            out.push([last, p]);
            last = p
        }
    };
    for s in plain(path).iter() {
        let to = match *s {
            Seg::M(x, y) => {
                curve(at, at, start, start);
                start = [x, y];
                start
            }
            Seg::L(x, y) => {
                curve(at, at, [x, y], [x, y]);
                [x, y]
            }
            Seg::Q(a, b, x, y) | Seg::K(a, b, _, x, y) => {
                let two = |p: f32, q: f32| p + (q - p) * 2.0 / 3.0;
                curve(at, [two(at[0], a), two(at[1], b)], [two(x, a), two(y, b)], [x, y]);
                [x, y]
            }
            Seg::C(a, b, c, d, x, y) => {
                curve(at, [a, b], [c, d], [x, y]);
                [x, y]
            }
            Seg::Z => {
                curve(at, at, start, start);
                start
            }
        };
        at = to
    }
    curve(at, at, start, start);
    out
}
/// How much of each pixel is inside an outline.
pub(crate) fn coverage(path: &[Seg], area: Rect, z: f32, w: usize, h: usize) -> Vec<f32> {
    covered(&flat(path, 0.1 / z), area, z, w, h)
}
/// How much of each pixel is inside: each line adds what is on its right, a row at a time.
fn covered(lines: &[[[f32; 2]; 2]], area: Rect, z: f32, w: usize, h: usize) -> Vec<f32> {
    let mut sum = vec![0.0f32; (w + 2) * h];
    for [a, b] in lines {
        let p = |p: &[f32; 2]| [(p[0] - area[0]) * z, (p[1] - area[1]) * z];
        let (mut a, mut b, mut way) = (p(a), p(b), 1.0);
        if a[1] == b[1] {
            continue;
        }
        if a[1] > b[1] {
            std::mem::swap(&mut a, &mut b);
            way = -1.0
        }
        let slope = (b[0] - a[0]) / (b[1] - a[1]);
        let (top, end) = (a[1].max(0.0), b[1].min(h as f32));
        let mut y = top.floor() as usize;
        while (y as f32) < end && y < h {
            let (y0, y1) = (top.max(y as f32), end.min(y as f32 + 1.0));
            let dy = (y1 - y0) * way;
            // In thin slices a line is a point: exact enough for what will be blurred.
            let x = (a[0] + slope * ((y0 + y1) / 2.0 - a[1])).clamp(0.0, w as f32);
            let i = x.floor() as usize;
            let part = x - i as f32;
            let row = y * (w + 2);
            sum[row + i] += dy * (1.0 - part);
            sum[row + i + 1] += dy * part;
            y += 1
        }
    }
    let mut out = Vec::with_capacity(w * h);
    for row in sum.chunks(w + 2) {
        let mut on = 0.0;
        for v in &row[..w] {
            on += v;
            out.push(f32::min(f32::abs(on), 1.0))
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_square_fades_at_its_edge() {
        let path = [Seg::M(10.0, 10.0), Seg::L(50.0, 10.0), Seg::L(50.0, 50.0), Seg::L(10.0, 50.0), Seg::Z];
        let s = soft(&path, [0.0, 0.0, 60.0, 60.0], 4.0, false).unwrap();
        let at = |x: f32, y: f32| s.alpha[(y * s.h as f32 / s.rect[3]) as usize * s.w + (x * s.w as f32 / s.rect[2]) as usize];
        assert_eq!((at(30.0, 30.0), at(1.0, 1.0)), (255, 0));
        assert!((110..145).contains(&at(10.0, 30.0)), "{}", at(10.0, 30.0));
        let out = soft(&path, [0.0, 0.0, 60.0, 60.0], 4.0, true).unwrap();
        assert_eq!((out.alpha[0], out.alpha[30 * out.h / 60 * out.w + 30 * out.w / 60]), (255, 0))
    }
}
