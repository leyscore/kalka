//! ICC colour profiles embedded in images: conversion to sRGB of matrix profiles (photos, screenshots).
//! A table based profile, or a printer profile, leaves the image as is.

use crate::maths::Maths;
/// XYZ (D50 white) to linear sRGB.
const OUT: [[f32; 3]; 3] = [[3.133_856, -1.616_866_7, -0.490_614_6], [-0.978_768_4, 1.916_141_5, 0.033_454], [0.071_945_3, -0.228_991_4, 1.405_242_7]];

fn u32_at(d: &[u8], i: usize) -> Option<u32> {
    Some(u32::from_be_bytes(d.get(i..i + 4)?.try_into().ok()?))
}
fn u16_at(d: &[u8], i: usize) -> Option<u16> {
    Some(u16::from_be_bytes(d.get(i..i + 2)?.try_into().ok()?))
}
fn fixed(d: &[u8], i: usize) -> Option<f32> {
    Some(u32_at(d, i)? as i32 as f32 / 65536.0)
}
fn tag<'a>(d: &'a [u8], n: &[u8; 4]) -> Option<&'a [u8]> {
    let k = u32_at(d, 128)?.min(200) as usize;
    let e = (0..k).map(|i| 132 + i * 12).find(|e| d.get(*e..e + 4) == Some(n))?;
    let (o, l) = (u32_at(d, e + 4)? as usize, u32_at(d, e + 8)? as usize);
    d.get(o..o.checked_add(l)?)
}
/// Curve of a channel, read for the 256 possible values.
fn curve(t: &[u8]) -> Option<[f32; 256]> {
    let f: Box<dyn Fn(f32) -> f32> = match t.get(..4)? {
        b"curv" => match u32_at(t, 8)? as usize {
            0 => Box::new(|x| x),
            1 => {
                let g = u16_at(t, 12)? as f32 / 256.0;
                Box::new(move |x| x.powf_(g))
            }
            n => {
                let v: Vec<f32> = t.get(12..12 + n.checked_mul(2)?)?.chunks_exact(2).map(|b| u16::from_be_bytes([b[0], b[1]]) as f32 / 65535.0).collect();
                Box::new(move |x| {
                    let p = x * (v.len() - 1) as f32;
                    let i = (p as usize).min(v.len() - 2);
                    v[i] + (v[i + 1] - v[i]) * (p - i as f32)
                })
            }
        },
        b"para" => {
            let k = u16_at(t, 8)? as usize;
            let p: Vec<f32> = (0..*[1, 3, 4, 5, 7].get(k)?).map(|i| fixed(t, 12 + i * 4)).collect::<Option<_>>()?;
            let q = |i: usize| p.get(i).copied().unwrap_or(0.0);
            let (g, a, b) = (q(0), if k == 0 { 1.0 } else { q(1) }, q(2));
            // Below `d`, a line c·x + f; above, a power shifted by e
            let (c, d, e, f) = match k {
                0 => (0.0, 0.0, 0.0, 0.0),
                1 => (0.0, -b / a, 0.0, 0.0),
                2 => (0.0, -b / a, q(3), q(3)),
                3 => (q(3), q(4), 0.0, 0.0),
                _ => (q(3), q(4), q(5), q(6)),
            };
            Box::new(move |x| if x >= d { (a * x + b).max(0.0).powf_(g) + e } else { c * x + f })
        }
        _ => return None,
    };
    Some(std::array::from_fn(|i| f(i as f32 / 255.0).clamp(0.0, 1.0)))
}
fn encode(x: f32) -> f32 {
    if x <= 0.003_130_8 { x * 12.92 } else { 1.055 * x.powf_(1.0 / 2.4) - 0.055 }
}

/// Converts unpremultiplied RGBA pixels to sRGB.
pub fn apply(p: &[u8], px: &mut [u8]) {
    convert(p, px);
}
fn convert(p: &[u8], px: &mut [u8]) -> Option<()> {
    if p.get(20..24)? != b"XYZ " {
        return None;
    }
    let gray = match p.get(16..20)? {
        b"RGB " => false,
        b"GRAY" => true,
        _ => return None,
    };
    let (c, m) = if gray {
        ([curve(tag(p, b"kTRC")?)?; 3], [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]])
    } else {
        let xyz = |n| {
            let t = tag(p, n)?;
            Some([fixed(t, 8)?, fixed(t, 12)?, fixed(t, 16)?])
        };
        let v = [xyz(b"rXYZ")?, xyz(b"gXYZ")?, xyz(b"bXYZ")?];
        let m: [[f32; 3]; 3] = std::array::from_fn(|i| std::array::from_fn(|j| (0..3).map(|k| OUT[i][k] * v[j][k]).sum()));
        ([curve(tag(p, b"rTRC")?)?, curve(tag(p, b"gTRC")?)?, curve(tag(p, b"bTRC")?)?], m)
    };
    turn(&c, &m, px)
}
/// Colours of a PNG without a profile that gives its curve (gAMA) and primaries (cHRM). Like Chromium, both are needed,
/// and nothing that contradicts them (iCCP, sRGB).
pub fn png(d: &[u8], px: &mut [u8]) -> Option<()> {
    let (mut gama, mut chrm, mut i) = (None, None, 8);
    loop {
        let (l, c) = (u32_at(d, i)? as usize, d.get(i + 4..i + 8)?);
        let v = d.get(i + 8..(i + 8).checked_add(l)?)?;
        match c {
            b"iCCP" | b"sRGB" | b"cICP" => return None,
            b"gAMA" => gama = Some(u32_at(v, 0)?),
            b"cHRM" => chrm = Some(v),
            b"IDAT" => break,
            _ => {}
        }
        i += 12 + l
    }
    let (g, c) = (gama.filter(|g| *g > 0)?, chrm?);
    let at = |i: usize| Some(u32_at(c, i * 4)? as f32 / 1e5);
    let xyz = |i: usize| {
        let (x, y) = (at(i * 2)?, at(i * 2 + 1)?);
        (y > 0.0).then_some([x / y, 1.0, (1.0 - x - y) / y])
    };
    let (w, p) = (xyz(0)?, [xyz(1)?, xyz(2)?, xyz(3)?]);
    // Amount of each primary to get white back, then move the white to D50 (Bradford)
    let p: [[f32; 3]; 3] = std::array::from_fn(|i| std::array::from_fn(|j| p[j][i]));
    let s = apply3(&inverse(&p)?, w);
    const B: [[f32; 3]; 3] = [[0.8951, 0.2664, -0.1614], [-0.7502, 1.7135, 0.0367], [0.0389, -0.0685, 1.0296]];
    let (from, to) = (apply3(&B, w), apply3(&B, [0.964_22, 1.0, 0.825_21]));
    let back = inverse(&B)?;
    let v: [[f32; 3]; 3] = std::array::from_fn(|j| {
        let c = apply3(&B, std::array::from_fn(|i| p[i][j] * s[j]));
        apply3(&back, std::array::from_fn(|i| c[i] * to[i] / from[i]))
    });
    let m = std::array::from_fn(|i| std::array::from_fn(|j| (0..3).map(|k| OUT[i][k] * v[j][k]).sum()));
    let g = 1e5 / g as f32;
    turn(&[std::array::from_fn(|i| (i as f32 / 255.0).powf_(g)); 3], &m, px)
}
fn apply3(m: &[[f32; 3]; 3], v: [f32; 3]) -> [f32; 3] {
    m.map(|r| r[0] * v[0] + r[1] * v[1] + r[2] * v[2])
}
fn inverse(m: &[[f32; 3]; 3]) -> Option<[[f32; 3]; 3]> {
    let k = |i: usize, j: usize| {
        let (a, b, c, d) = ((i + 1) % 3, (i + 2) % 3, (j + 1) % 3, (j + 2) % 3);
        m[a][c] * m[b][d] - m[a][d] * m[b][c]
    };
    let d = (0..3).map(|j| m[0][j] * k(0, j)).sum::<f32>();
    (d.abs() > 1e-9).then(|| std::array::from_fn(|i| std::array::from_fn(|j| k(j, i) / d)))
}
/// Applies three curves then a matrix to linear sRGB.
fn turn(c: &[[f32; 256]; 3], m: &[[f32; 3]; 3], px: &mut [u8]) -> Option<()> {
    let table: Vec<u8> = (0..=4096).map(|i| (encode(i as f32 / 4096.0) * 255.0 + 0.5) as u8).collect();
    let out = |r: u8, g: u8, b: u8| -> [u8; 3] {
        let v = [c[0][r as usize], c[1][g as usize], c[2][b as usize]];
        m.map(|k| {
            let x = (k[0] * v[0] + k[1] * v[1] + k[2] * v[2]).clamp(0.0, 1.0);
            // Very dark tones need more than the table
            if x < 0.02 { (encode(x) * 255.0 + 0.5) as u8 } else { table[(x * 4096.0 + 0.5) as usize] }
        })
    };
    // The profile is sRGB itself: nothing to do
    let near = |a: [u8; 3], b: [u8; 3]| a.iter().zip(b).all(|(a, b)| a.abs_diff(b) <= 1);
    if [0u8, 32, 64, 128, 192, 255].iter().all(|v| [[*v, 0, 0], [0, *v, 0], [0, 0, *v], [*v, *v, *v]].iter().all(|c| near(out(c[0], c[1], c[2]), *c))) {
        return None;
    }
    let mut last = ([0u8; 3], out(0, 0, 0));
    for q in px.chunks_exact_mut(4) {
        let k = [q[0], q[1], q[2]];
        if k != last.0 {
            last = (k, out(k[0], k[1], k[2]))
        }
        q[..3].copy_from_slice(&last.1)
    }
    Some(())
}
