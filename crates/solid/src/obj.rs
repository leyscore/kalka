// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Wavefront OBJ, and the MTL beside it.
use crate::math::{V3, v3};
use crate::mesh::{Mesh, Model, See, Stuff};
use crate::read::{MOST_FACES, Trouble, skin};
use crate::smooth::smooth;
use std::collections::HashMap;

fn three(w: &mut std::str::SplitWhitespace) -> Option<V3> {
    let mut n = || w.next()?.parse::<f32>().ok();
    Some(v3(n()?, n()?, n()?))
}

pub fn read(bytes: &[u8], beside: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<Model, Trouble> {
    let text = String::from_utf8_lossy(bytes);
    let mut m = Model::default();
    let (mut at, mut uv, mut up, mut tints): (Vec<V3>, Vec<[f32; 2]>, Vec<V3>, Vec<V3>) = Default::default();
    let mut names: HashMap<String, usize> = HashMap::new();
    let mut known: HashMap<(usize, usize, usize, usize), u32> = HashMap::new();
    let mut stuffs = vec![Stuff::default()];
    let mut meshes: Vec<Mesh> = vec![Mesh::default()];
    let (mut now, mut faces) = (0, 0);
    // A line may go on after a backslash.
    let joined;
    let text: &str = if text.contains("\\\n") || text.contains("\\\r\n") {
        joined = text.replace("\\\r\n", " ").replace("\\\n", " ");
        &joined
    } else {
        &text
    };
    for line in text.lines() {
        let mut w = line.split_whitespace();
        match w.next() {
            Some("v") => {
                at.push(three(&mut w).ok_or(Trouble::Unreadable)?);
                if let Some(c) = three(&mut w) {
                    tints.resize(at.len() - 1, V3::all(1.0));
                    tints.push(v3(crate::mesh::linear(c.x), crate::mesh::linear(c.y), crate::mesh::linear(c.z)))
                }
            }
            Some("vn") => up.push(three(&mut w).ok_or(Trouble::Unreadable)?),
            Some("vt") => {
                let mut n = || w.next().and_then(|v| v.parse::<f32>().ok()).unwrap_or(0.0);
                let (u, v) = (n(), n());
                uv.push([u, 1.0 - v])
            }
            Some("mtllib") => {
                let name = line.trim_start().trim_start_matches("mtllib").trim();
                // Colours that are not there are no reason to refuse the shape.
                if let Some(b) = beside(name) {
                    library(&String::from_utf8_lossy(&b), beside, &mut m, &mut stuffs, &mut names)
                }
            }
            Some("usemtl") => {
                now = names.get(line.trim_start().trim_start_matches("usemtl").trim()).copied().unwrap_or(0);
                while meshes.len() <= now {
                    let stuff = meshes.len();
                    meshes.push(Mesh { stuff, ..Mesh::default() })
                }
            }
            Some("f") => {
                let mut ring: Vec<u32> = vec![];
                for c in w {
                    let mut k = c.split('/');
                    // Counted from one, or back from the last.
                    let mut one = |long: usize| -> Option<usize> {
                        let i = k.next()?.parse::<i64>().ok()?;
                        let i = if i < 0 { long as i64 + i } else { i - 1 };
                        usize::try_from(i).ok().filter(|i| *i < long)
                    };
                    let p = one(at.len()).ok_or(Trouble::Unreadable)?;
                    let (t, n) = (one(uv.len()).unwrap_or(usize::MAX), one(up.len()).unwrap_or(usize::MAX));
                    let mesh = &mut meshes[now];
                    ring.push(*known.entry((now, p, t, n)).or_insert_with(|| {
                        mesh.at.push(at[p]);
                        mesh.uv.push(uv.get(t).copied().unwrap_or_default());
                        mesh.normals.push(up.get(n).copied().unwrap_or(V3::ZERO));
                        mesh.tints.push(tints.get(p).copied().unwrap_or(V3::all(1.0)));
                        mesh.at.len() as u32 - 1
                    }))
                }
                faces += ring.len().saturating_sub(2);
                if faces > MOST_FACES {
                    return Err(Trouble::TooBig);
                }
                meshes[now].faces.extend(ring.windows(2).skip(1).map(|c| [ring[0], c[0], c[1]]))
            }
            _ => {}
        }
    }
    for s in &mut meshes {
        if tints.is_empty() {
            s.tints.clear()
        }
        if uv.is_empty() {
            s.uv.clear()
        }
        if s.normals.iter().any(|n| n.len() < 1e-6) {
            smooth(s)
        }
    }
    m.meshes = meshes;
    m.stuffs = stuffs;
    Ok(m)
}

fn library(text: &str, beside: &dyn Fn(&str) -> Option<Vec<u8>>, m: &mut Model, stuffs: &mut Vec<Stuff>, names: &mut HashMap<String, usize>) {
    let mut now = 0;
    let mut pictures: HashMap<String, Option<usize>> = HashMap::new();
    for line in text.lines().map(str::trim) {
        let (key, rest) = line.split_once(char::is_whitespace).unwrap_or((line, ""));
        let rest = rest.trim();
        if key == "newmtl" {
            stuffs.push(Stuff::default());
            now = stuffs.len() - 1;
            names.insert(rest.to_string(), now);
            continue;
        }
        let one = rest.split_whitespace().next().and_then(|v| v.parse::<f32>().ok()).filter(|v| v.is_finite());
        let color = three(&mut rest.split_whitespace());
        // Settings come first, the name last.
        let mut picture = || {
            let name = if rest.starts_with('-') { rest.split_whitespace().last()? } else { rest };
            let name = name.replace('\\', "/");
            *pictures.entry(name.clone()).or_insert_with(|| {
                m.skins.push(skin(&beside(&name)?)?);
                Some(m.skins.len() - 1)
            })
        };
        // The first stands for what no file names.
        let s = &mut stuffs[now];
        match (key, one, color) {
            ("Kd", _, Some(c)) => s.color = c,
            ("Ke", _, Some(c)) => s.glow = c,
            ("Ns", Some(v), _) => s.rough = (2.0 / (v.max(0.0) + 2.0)).sqrt().sqrt().clamp(0.05, 1.0),
            ("Pr", Some(v), _) => s.rough = v.clamp(0.0, 1.0),
            ("Pm", Some(v), _) => s.metal = v.clamp(0.0, 1.0),
            ("d", Some(v), _) => s.alpha = v.clamp(0.0, 1.0),
            ("Tr", Some(v), _) => s.alpha = 1.0 - v.clamp(0.0, 1.0),
            ("map_Kd", ..) => {
                s.color_skin = picture();
                if s.color_skin.is_some() {
                    // Many apps leave black under a picture.
                    s.color = if s.color.len() < 0.01 { V3::all(1.0) } else { s.color }
                }
            }
            ("map_Ke", ..) => s.glow_skin = picture(),
            ("norm", ..) => s.bump_skin = picture(),
            _ => {}
        }
        s.see = if s.alpha < 0.99 { See::Clear } else { See::Solid }
    }
}
