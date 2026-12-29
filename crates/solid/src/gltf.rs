// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! glTF 2.0, in one file or in several: <https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html>.
use crate::math::{M4, V3, v3};
use crate::mesh::{Mesh, Model, See, Skin, Stuff, linear, shown};
use crate::moves::{Clip, How, Moves, Part, Put, Track, What};
use crate::read::{MOST_BYTES, MOST_FACES, Trouble, skin};
use base64::Engine;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::Arc;

/// The most shapes a surface goes between, and the most points all of them have.
const MOST_SHAPES: usize = 256;
const MOST_SHAPED: usize = 24_000_000;

struct File<'a> {
    json: Value,
    buffers: Vec<Vec<u8>>,
    beside: &'a dyn Fn(&str) -> Option<Vec<u8>>,
}
fn four(b: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_le_bytes(b.get(at..at.checked_add(4)?)?.try_into().ok()?))
}
fn index(v: &Value) -> Option<usize> {
    v.as_u64().map(|v| v as usize)
}
fn floats<const N: usize>(v: &Value, or: [f32; N]) -> [f32; N] {
    let mut out = or;
    if let Some(a) = v.as_array().filter(|a| a.len() == N) {
        for (o, v) in out.iter_mut().zip(a) {
            *o = v.as_f64().map_or(*o, |v| v as f32)
        }
    }
    out
}
fn float(v: &Value, or: f32) -> f32 {
    v.as_f64().map_or(or, |v| v as f32)
}

pub fn read(bytes: &[u8], beside: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<Model, Trouble> {
    open(bytes, beside)?.model()
}
/// The same file with all it needs inside it, its animations too.
pub fn pack(bytes: &[u8], beside: &dyn Fn(&str) -> Option<Vec<u8>>) -> Option<Vec<u8>> {
    let mut f = open(bytes, beside).ok()?;
    let mut bin: Vec<u8> = vec![];
    let mut starts = vec![];
    for b in &f.buffers {
        starts.push(bin.len());
        bin.extend(b);
        bin.resize(bin.len().next_multiple_of(4), 0)
    }
    for v in f.json["bufferViews"].as_array_mut().into_iter().flatten() {
        let start = *starts.get(index(&v["buffer"])?)?;
        v["byteOffset"] = (index(&v["byteOffset"]).unwrap_or(0) + start).into();
        v["buffer"] = 0.into()
    }
    for i in 0..f.json["images"].as_array().map_or(0, Vec::len) {
        // One that is not there is missing, as it was.
        let Some(got) = f.json["images"][i]["uri"].as_str().and_then(|u| f.fetch(u).ok()) else { continue };
        let kind = if got.starts_with(b"\x89PNG") { "image/png" } else if got.starts_with(b"RIFF") { "image/webp" } else { "image/jpeg" };
        let view = json!({"buffer": 0, "byteOffset": bin.len(), "byteLength": got.len()});
        if !f.json["bufferViews"].is_array() {
            f.json["bufferViews"] = json!([])
        }
        let views = f.json["bufferViews"].as_array_mut()?;
        views.push(view);
        let at = views.len() - 1;
        let image = f.json["images"][i].as_object_mut()?;
        image.shift_remove("uri");
        image.insert("bufferView".into(), at.into());
        image.insert("mimeType".into(), kind.into());
        bin.extend(got);
        bin.resize(bin.len().next_multiple_of(4), 0);
        if bin.len() > MOST_BYTES {
            return None;
        }
    }
    f.json["buffers"] = json!([{"byteLength": bin.len()}]);
    Some(glb(&f.json, &bin))
}
fn open<'a>(bytes: &[u8], beside: &'a dyn Fn(&str) -> Option<Vec<u8>>) -> Result<File<'a>, Trouble> {
    let (text, inside) = if bytes.starts_with(b"glTF") { parts(bytes).ok_or(Trouble::Unreadable)? } else { (bytes, None) };
    let json: Value = serde_json::from_slice(text).map_err(|_| Trouble::Unreadable)?;
    if !json["asset"]["version"].as_str().is_some_and(|v| v.starts_with("2.")) {
        return Err(Trouble::Unreadable);
    }
    for e in json["extensionsRequired"].as_array().into_iter().flatten().filter_map(Value::as_str) {
        if matches!(e, "KHR_draco_mesh_compression" | "EXT_meshopt_compression" | "KHR_meshopt_compression") {
            return Err(Trouble::Packed);
        }
    }
    let mut f = File { json, buffers: vec![], beside };
    let list = f.json["buffers"].as_array().cloned().unwrap_or_default();
    let mut weight = 0;
    for (i, b) in list.iter().enumerate() {
        let got = match b["uri"].as_str() {
            Some(uri) => f.fetch(uri)?,
            None if i == 0 => inside.unwrap_or_default().to_vec(),
            None => vec![],
        };
        weight += got.len();
        if weight > MOST_BYTES {
            return Err(Trouble::TooBig);
        }
        f.buffers.push(got)
    }
    Ok(f)
}
/// The text and the numbers of a binary file.
fn parts(b: &[u8]) -> Option<(&[u8], Option<&[u8]>)> {
    let (mut at, mut text, mut inside) = (12, None, None);
    while let (Some(long), Some(kind)) = (four(b, at), four(b, at + 4)) {
        let from = at + 8;
        let to = from.checked_add(long as usize)?.min(b.len());
        match kind {
            0x4E4F534A => text = text.or(Some(&b[from..to])),
            0x004E4942 => inside = inside.or(Some(&b[from..to])),
            _ => {}
        }
        at = to
    }
    Some((text?, inside))
}

impl File<'_> {
    fn fetch(&self, uri: &str) -> Result<Vec<u8>, Trouble> {
        if let Some(d) = uri.strip_prefix("data:") {
            let (_, d) = d.split_once(";base64,").ok_or(Trouble::Unreadable)?;
            return base64::engine::general_purpose::STANDARD.decode(d).map_err(|_| Trouble::Unreadable);
        }
        let name = plain(uri);
        (self.beside)(&name).ok_or(Trouble::Missing(name))
    }
    fn view(&self, i: usize) -> Option<(&[u8], usize)> {
        let v = &self.json["bufferViews"][i];
        let from = index(&v["byteOffset"]).unwrap_or(0);
        let b = self.buffers.get(index(&v["buffer"])?)?;
        Some((b.get(from..from.checked_add(index(&v["byteLength"])?)?)?, index(&v["byteStride"]).unwrap_or(0)))
    }
    /// The numbers of a list, `n` by `n`.
    fn numbers(&self, i: Option<usize>, n: usize) -> Option<Vec<f32>> {
        let a = &self.json["accessors"][i?];
        let count = index(&a["count"])?;
        let has = match a["type"].as_str()? {
            "SCALAR" => 1,
            "VEC2" => 2,
            "VEC3" => 3,
            "VEC4" => 4,
            "MAT4" => 16,
            _ => return None,
        };
        let kind = a["componentType"].as_u64()?;
        let whole = a["normalized"].as_bool().unwrap_or(false);
        // A list that says it is longer than any file could be.
        if count > MOST_BYTES / 4 || has < n {
            return None;
        }
        let mut out = match index(&a["bufferView"]) {
            Some(v) => self.run(v, index(&a["byteOffset"]).unwrap_or(0), kind, whole, count, has)?,
            None if a["sparse"].is_object() => vec![0.0; count.checked_mul(has).filter(|n| *n < MOST_BYTES / 4)?],
            None => return None,
        };
        if let Some(s) = a["sparse"].as_object() {
            let many = index(s.get("count")?)?.min(count);
            let (at, to) = (s.get("indices")?, s.get("values")?);
            let at = self.run(index(&at["bufferView"])?, index(&at["byteOffset"]).unwrap_or(0), at["componentType"].as_u64()?, false, many, 1)?;
            let to = self.run(index(&to["bufferView"])?, index(&to["byteOffset"]).unwrap_or(0), kind, whole, many, has)?;
            for (k, i) in at.iter().enumerate() {
                let i = *i as usize * has;
                out.get_mut(i..i + has)?.copy_from_slice(&to[k * has..(k + 1) * has])
            }
        }
        if has > n {
            out = out.chunks_exact(has).flat_map(|c| &c[..n]).copied().collect()
        }
        Some(out)
    }
    fn run(&self, view: usize, from: usize, kind: u64, whole: bool, count: usize, has: usize) -> Option<Vec<f32>> {
        let (b, stride) = self.view(view)?;
        let size = match kind {
            5120 | 5121 => 1,
            5122 | 5123 => 2,
            5125 | 5126 => 4,
            _ => return None,
        };
        let stride = if stride == 0 { size * has } else { stride };
        if count == 0 {
            return Some(vec![]);
        }
        let last = from.checked_add(stride.checked_mul(count - 1)?)?.checked_add(size * has)?;
        let b = b.get(from..last)?;
        let mut out = Vec::with_capacity(count * has);
        for i in 0..count {
            for k in 0..has {
                let v = &b[i * stride + k * size..][..size];
                out.push(match (kind, v) {
                    (5120, [a]) => if whole { (*a as i8 as f32 / 127.0).max(-1.0) } else { *a as i8 as f32 },
                    (5121, [a]) => if whole { *a as f32 / 255.0 } else { *a as f32 },
                    (5122, [a, b]) => { let v = i16::from_le_bytes([*a, *b]) as f32; if whole { (v / 32767.0).max(-1.0) } else { v } }
                    (5123, [a, b]) => { let v = u16::from_le_bytes([*a, *b]) as f32; if whole { v / 65535.0 } else { v } }
                    (5125, [a, b, c, d]) => u32::from_le_bytes([*a, *b, *c, *d]) as f32,
                    (_, [a, b, c, d]) => f32::from_le_bytes([*a, *b, *c, *d]),
                    _ => return None,
                })
            }
        }
        Some(out)
    }
    /// Places in lists: not through `f32`, which forgets the last digits past sixteen million.
    fn places(&self, i: usize) -> Option<Vec<u32>> {
        let a = &self.json["accessors"][i];
        let count = index(&a["count"])?;
        let (b, _) = self.view(index(&a["bufferView"])?)?;
        let b = b.get(index(&a["byteOffset"]).unwrap_or(0)..)?;
        Some(match a["componentType"].as_u64()? {
            5121 => b.get(..count)?.iter().map(|v| *v as u32).collect(),
            5123 => b.get(..count.checked_mul(2)?)?.chunks_exact(2).map(|v| u16::from_le_bytes([v[0], v[1]]) as u32).collect(),
            5125 => b.get(..count.checked_mul(4)?)?.chunks_exact(4).map(|v| u32::from_le_bytes([v[0], v[1], v[2], v[3]])).collect(),
            _ => return None,
        })
    }

    fn model(&self) -> Result<Model, Trouble> {
        let mut m = Model::default();
        let mut skins: Vec<Option<Option<usize>>> = vec![None; self.json["images"].as_array().map_or(0, Vec::len)];
        for s in self.json["materials"].as_array().into_iter().flatten() {
            let s = self.stuff(s, &mut m.skins, &mut skins);
            m.stuffs.push(s)
        }
        // For the surfaces that name none.
        m.stuffs.push(Stuff { color: V3::all(1.0), rough: 0.6, ..Stuff::default() });
        let nodes = self.json["nodes"].as_array().map_or(&[][..], Vec::as_slice);
        let scene = &self.json["scenes"][index(&self.json["scene"]).unwrap_or(0)]["nodes"];
        let roots: Vec<usize> = match scene.as_array() {
            Some(a) => a.iter().filter_map(index).collect(),
            None => (0..nodes.len()).collect(),
        };
        // Whoever holds another comes before it. One seen twice would be a loop.
        let mut seen = vec![false; nodes.len()];
        let mut left: Vec<(usize, Option<usize>)> = roots.into_iter().rev().map(|r| (r, None)).collect();
        let mut v = Moves::default();
        while let Some((i, up)) = left.pop() {
            let Some(n) = nodes.get(i).filter(|_| !seen[i]) else { continue };
            seen[i] = true;
            v.order.push((i, up));
            left.extend(n["children"].as_array().into_iter().flatten().rev().filter_map(index).map(|c| (c, Some(i))))
        }
        v.puts = nodes.iter().map(place).collect();
        v.weights = nodes.iter().map(|n| self.weights(n)).collect();
        v.bones = self.json["skins"].as_array().into_iter().flatten().map(|s| self.bones(s)).collect();
        let mut room = MOST_SHAPED;
        for (i, _) in v.order.clone() {
            let n = &nodes[i];
            let Some(mesh) = index(&n["mesh"]) else { continue };
            for p in self.json["meshes"][mesh]["primitives"].as_array().into_iter().flatten() {
                if p["extensions"]["KHR_draco_mesh_compression"].is_object() && index(&p["attributes"]["POSITION"]).is_none_or(|a| self.json["accessors"][a]["bufferView"].is_null()) {
                    return Err(Trouble::Packed);
                }
                let Some((got, mut part)) = self.surface(p, &m.stuffs, &mut room).filter(|s| !s.0.faces.is_empty()) else { continue };
                if m.faces() + got.faces.len() > MOST_FACES {
                    return Err(Trouble::TooBig);
                }
                (part.node, part.skin) = (i, index(&n["skin"]));
                m.meshes.push(got);
                v.parts.push(part)
            }
        }
        for ((m, (at, normals)), mirror) in m.meshes.iter_mut().zip(v.pose(None)).zip(v.mirrors()) {
            (m.at, m.normals) = (at, normals);
            if mirror {
                m.faces.iter_mut().for_each(|f| f.swap(1, 2))
            }
        }
        v.clips = self.clips(&v);
        if !v.clips.is_empty() {
            m.moves = Some(Arc::new(v))
        }
        Ok(m)
    }
    /// How much of each shape a part starts with.
    fn weights(&self, n: &Value) -> Vec<f32> {
        let of = n["weights"].as_array().or_else(|| self.json["meshes"][index(&n["mesh"])?]["weights"].as_array());
        of.into_iter().flatten().take(MOST_SHAPES).map(|v| float(v, 0.0)).collect()
    }
    fn bones(&self, s: &Value) -> Vec<(usize, M4)> {
        let back = self.numbers(index(&s["inverseBindMatrices"]), 16);
        let one = |(k, j): (usize, &Value)| (index(j).unwrap_or(usize::MAX), back.as_ref().and_then(|b| b.get(k * 16..k * 16 + 16)).map_or(M4::SAME, columns));
        s["joints"].as_array().into_iter().flatten().enumerate().map(one).collect()
    }
    fn clips(&self, v: &Moves) -> Vec<Clip> {
        // Many tracks often share their times, and a file that says so a million times stays small.
        let mut room = MOST_BYTES / 4;
        let mut known: HashMap<(usize, usize), Vec<f32>> = HashMap::new();
        let mut out = vec![];
        for a in self.json["animations"].as_array().into_iter().flatten() {
            let mut tracks = vec![];
            for c in a["channels"].as_array().into_iter().flatten() {
                let mut one = || {
                    let node = index(&c["target"]["node"]).filter(|n| *n < v.puts.len())?;
                    let (what, wide, each) = match c["target"]["path"].as_str()? {
                        "translation" => (What::At, 3, 3),
                        "rotation" => (What::Turn, 4, 4),
                        "scale" => (What::Size, 3, 3),
                        "weights" => (What::Shapes, 0, 1),
                        _ => return None,
                    };
                    let s = &a["samplers"][index(&c["sampler"])?];
                    let how = match s["interpolation"].as_str() {
                        Some("STEP") => How::Steps,
                        Some("CUBICSPLINE") => How::Curve,
                        _ => How::Straight,
                    };
                    let mut list = |i: &Value, each: usize| {
                        let i = index(i)?;
                        if !known.contains_key(&(i, each)) {
                            known.insert((i, each), self.numbers(Some(i), each)?);
                        }
                        let l = &known[&(i, each)];
                        room = room.checked_sub(l.len())?;
                        Some(l.clone())
                    };
                    let (times, values) = (list(&s["input"], 1)?, list(&s["output"], each)?);
                    let keys = times.len() * if how == How::Curve { 3 } else { 1 };
                    if times.is_empty() || !times.is_sorted() || !times.iter().chain(&values).all(|v| v.is_finite()) {
                        return None;
                    }
                    let wide = if wide == 0 { (values.len() / keys).min(MOST_SHAPES) } else { wide };
                    (wide > 0 && values.len() == keys * wide).then_some(Track { node, what, how, times, values, wide })
                };
                tracks.extend(one())
            }
            let long = tracks.iter().filter_map(|t: &Track| t.times.last()).fold(0.0f32, |a, b| a.max(*b));
            // One pose held is no movement.
            if long > 0.0 && tracks.iter().any(|t| t.times.len() > 1) {
                out.push(Clip { name: a["name"].as_str().unwrap_or_default().chars().take(80).collect(), long, tracks })
            }
        }
        out
    }
    /// A surface as the file has it, with what will move it.
    fn surface(&self, p: &Value, stuffs: &[Stuff], room: &mut usize) -> Option<(Mesh, Part)> {
        let a = &p["attributes"];
        let three = |name: &str| self.numbers(index(&a[name]), 3).map(|v| v.chunks_exact(3).map(|c| v3(c[0], c[1], c[2])).collect::<Vec<_>>());
        let at = three("POSITION")?;
        let n = at.len();
        let stuff = index(&p["material"]).filter(|i| *i + 1 < stuffs.len()).unwrap_or(stuffs.len() - 1);
        let base = &self.json["materials"][stuff]["pbrMetallicRoughness"]["baseColorTexture"];
        let set = index(&base["extensions"]["KHR_texture_transform"]["texCoord"]).or(index(&base["texCoord"])).unwrap_or(0);
        let mut m = Mesh { at, stuff, ..Mesh::default() };
        m.normals = three("NORMAL").filter(|v| v.len() == n).unwrap_or_default();
        m.uv = self.numbers(index(&a[format!("TEXCOORD_{set}")]), 2).map(|v| v.chunks_exact(2).map(|c| [c[0], c[1]]).collect::<Vec<_>>()).filter(|v| v.len() == n).unwrap_or_default();
        m.tints = three("COLOR_0").filter(|v| v.len() == n).unwrap_or_default();
        let t = &base["extensions"]["KHR_texture_transform"];
        if t.is_object() {
            let ([ox, oy], [sx, sy], (s, c)) = (floats(&t["offset"], [0.0; 2]), floats(&t["scale"], [1.0; 2]), float(&t["rotation"], 0.0).sin_cos());
            for u in &mut m.uv {
                let [x, y] = [u[0] * sx, u[1] * sy];
                *u = [c * x + s * y + ox, -s * x + c * y + oy]
            }
        }
        let line: Vec<u32> = match index(&p["indices"]) {
            Some(i) => self.places(i)?,
            None => (0..n as u32).collect(),
        };
        m.faces = match p["mode"].as_u64().unwrap_or(4) {
            4 => line.chunks_exact(3).map(|c| [c[0], c[1], c[2]]).collect(),
            5 => line.windows(3).enumerate().map(|(i, c)| if i % 2 == 0 { [c[0], c[1], c[2]] } else { [c[1], c[0], c[2]] }).collect(),
            6 => line.windows(2).skip(1).map(|c| [line[0], c[0], c[1]]).collect(),
            _ => return None,
        };
        let mut part = Part::default();
        let hold = self.numbers(index(&a["JOINTS_0"]), 4).filter(|v| v.len() == n * 4);
        let by = self.numbers(index(&a["WEIGHTS_0"]), 4).filter(|v| v.len() == n * 4);
        if let (Some(hold), Some(by)) = (hold, by) {
            part.hold = hold.chunks_exact(4).zip(by.chunks_exact(4)).map(|(h, b)| ([h[0], h[1], h[2], h[3]].map(|v| v as u16), [b[0], b[1], b[2], b[3]])).collect()
        }
        for t in p["targets"].as_array().into_iter().flatten().take(MOST_SHAPES) {
            let more = |name: &str| self.numbers(index(&t[name]), 3).map(|v| v.chunks_exact(3).map(|c| v3(c[0], c[1], c[2])).collect::<Vec<_>>()).filter(|v| v.len() == n).unwrap_or_default();
            let Some(left) = room.checked_sub(n) else { break };
            *room = left;
            part.shapes.push((more("POSITION"), more("NORMAL")))
        }
        if let Some(from) = m.finish() {
            part.follow(&from)
        }
        (part.at, part.normals) = (m.at.clone(), m.normals.clone());
        Some((m, part))
    }
    fn stuff(&self, s: &Value, skins: &mut Vec<Skin>, known: &mut [Option<Option<usize>>]) -> Stuff {
        let p = &s["pbrMetallicRoughness"];
        let e = &s["extensions"];
        let mut picture = |t: &Value| -> Option<usize> {
            let t = &self.json["textures"][index(&t["index"])?];
            let i = index(&t["source"]).or(index(&t["extensions"]["EXT_texture_webp"]["source"]))?;
            let slot = known.get_mut(i)?;
            if slot.is_none() {
                let image = &self.json["images"][i];
                let bytes = match image["uri"].as_str() {
                    Some(u) => self.fetch(u).ok(),
                    None => index(&image["bufferView"]).and_then(|v| self.view(v)).map(|v| v.0.to_vec()),
                };
                *slot = Some(bytes.and_then(|b| skin(&b)).map(|s| {
                    skins.push(s);
                    skins.len() - 1
                }))
            }
            slot.flatten()
        };
        let old = &e["KHR_materials_pbrSpecularGlossiness"];
        let ([r, g, b, alpha], skin) = if old.is_object() {
            (floats(&old["diffuseFactor"], [1.0; 4]), picture(&old["diffuseTexture"]))
        } else {
            (floats(&p["baseColorFactor"], [1.0; 4]), picture(&p["baseColorTexture"]))
        };
        let [er, eg, eb] = floats(&s["emissiveFactor"], [0.0; 3]);
        Stuff {
            color: v3(r, g, b),
            alpha,
            metal: if old.is_object() { 0.0 } else { float(&p["metallicFactor"], 1.0) },
            rough: if old.is_object() { 1.0 - float(&old["glossinessFactor"], 1.0) } else { float(&p["roughnessFactor"], 1.0) },
            glow: v3(er, eg, eb) * float(&e["KHR_materials_emissive_strength"]["emissiveStrength"], 1.0),
            through: float(&e["KHR_materials_transmission"]["transmissionFactor"], 0.0),
            see: match s["alphaMode"].as_str() {
                Some("MASK") => See::Cut(float(&s["alphaCutoff"], 0.5)),
                Some("BLEND") => See::Clear,
                _ => See::Solid,
            },
            plain: e["KHR_materials_unlit"].is_object(),
            color_skin: skin,
            rough_skin: picture(&p["metallicRoughnessTexture"]),
            bump_skin: picture(&s["normalTexture"]),
            glow_skin: picture(&s["emissiveTexture"]),
            bump: float(&s["normalTexture"]["scale"], 1.0),
        }
    }
}
fn columns(b: &[f32]) -> M4 {
    let mut m = M4::SAME;
    for (i, v) in b.iter().take(16).enumerate() {
        m.0[i / 4][i % 4] = *v
    }
    m
}
fn place(n: &Value) -> Put {
    if n["matrix"].is_array() {
        return Put::Fixed(columns(&floats::<16>(&n["matrix"], [1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1.])));
    }
    Put::Parts(floats(&n["translation"], [0.0; 3]), floats(&n["rotation"], [0.0, 0.0, 0.0, 1.0]), floats(&n["scale"], [1.0; 3]))
}
/// A name as an address writes it, without its `%20`.
fn plain(uri: &str) -> String {
    let b = uri.as_bytes();
    let (mut out, mut i) = (vec![], 0);
    while i < b.len() {
        let hex = (b[i] == b'%').then(|| uri.get(i + 1..i + 3)).flatten().and_then(|h| u8::from_str_radix(h, 16).ok());
        out.push(hex.unwrap_or(b[i]));
        i += if hex.is_some() { 3 } else { 1 }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// One file that holds all of it, which other apps open too.
pub fn write(m: &Model) -> Vec<u8> {
    let mut bin: Vec<u8> = vec![];
    let (mut views, mut lists, mut surfaces) = (vec![], vec![], vec![]);
    let mut view = |bytes: Vec<u8>, bin: &mut Vec<u8>| {
        views.push(json!({"buffer": 0, "byteOffset": bin.len(), "byteLength": bytes.len()}));
        bin.extend(bytes);
        bin.resize(bin.len().next_multiple_of(4), 0);
        views.len() - 1
    };
    let raw = |v: &[V3]| v.iter().flat_map(|p| [p.x, p.y, p.z]).flat_map(f32::to_le_bytes).collect::<Vec<u8>>();
    for s in &m.meshes {
        let mut list = |bytes: Vec<u8>, count: usize, kind: &str, size: u32, bin: &mut Vec<u8>| {
            lists.push(json!({"bufferView": view(bytes, bin), "componentType": size, "count": count, "type": kind}));
            lists.len() - 1
        };
        let (a, b) = s.at.iter().fold((V3::all(f32::MAX), V3::all(f32::MIN)), |(a, b), p| (a.least(*p), b.most(*p)));
        let at = list(raw(&s.at), s.at.len(), "VEC3", 5126, &mut bin);
        let mut has = json!({"POSITION": at});
        if s.normals.len() == s.at.len() {
            has["NORMAL"] = list(raw(&s.normals), s.at.len(), "VEC3", 5126, &mut bin).into()
        }
        if s.uv.len() == s.at.len() {
            has["TEXCOORD_0"] = list(s.uv.iter().flatten().flat_map(|v| v.to_le_bytes()).collect(), s.at.len(), "VEC2", 5126, &mut bin).into()
        }
        if s.tints.len() == s.at.len() {
            has["COLOR_0"] = list(raw(&s.tints), s.at.len(), "VEC3", 5126, &mut bin).into()
        }
        let faces = list(s.faces.iter().flatten().flat_map(|v| v.to_le_bytes()).collect(), s.faces.len() * 3, "SCALAR", 5125, &mut bin);
        lists[at]["min"] = json!([a.x, a.y, a.z]);
        lists[at]["max"] = json!([b.x, b.y, b.z]);
        surfaces.push(json!({"attributes": has, "indices": faces, "material": s.stuff}))
    }
    let images: Vec<Value> = m
        .skins
        .iter()
        .map(|s| {
            let mut png = std::io::Cursor::new(vec![]);
            let flat: Vec<u8> = s.pixels.iter().flatten().copied().collect();
            // A picture that cannot be written is left out as an empty one: the shape still opens.
            let _ = image::write_buffer_with_format(&mut png, &flat, s.w, s.h, image::ExtendedColorType::Rgba8, image::ImageFormat::Png);
            json!({"bufferView": view(png.into_inner(), &mut bin), "mimeType": "image/png"})
        })
        .collect();
    let stuffs: Vec<Value> = m.stuffs.iter().map(material).collect();
    let mut all = json!({
        "asset": {"version": "2.0", "generator": "Kalka"},
        "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0}],
        "meshes": [{"primitives": surfaces}], "materials": stuffs,
        "accessors": lists, "bufferViews": views, "buffers": [{"byteLength": bin.len()}],
        "extensionsUsed": ["KHR_materials_unlit", "KHR_materials_transmission", "KHR_materials_emissive_strength"],
    });
    if !images.is_empty() {
        all["textures"] = (0..images.len()).map(|i| json!({"source": i})).collect();
        all["images"] = images.into()
    }
    glb(&all, &bin)
}
fn glb(all: &Value, bin: &[u8]) -> Vec<u8> {
    let mut text = all.to_string().into_bytes();
    text.resize(text.len().next_multiple_of(4), b' ');
    let mut out = b"glTF".to_vec();
    let put = |out: &mut Vec<u8>, v: usize| out.extend((v as u32).to_le_bytes());
    put(&mut out, 2);
    put(&mut out, 28 + text.len() + bin.len());
    put(&mut out, text.len());
    out.extend(b"JSON");
    out.extend(text);
    put(&mut out, bin.len());
    out.extend(b"BIN\0");
    out.extend(bin);
    out
}
fn material(s: &Stuff) -> Value {
    let three = |c: V3| json!([c.x, c.y, c.z]);
    let most = s.glow.x.max(s.glow.y).max(s.glow.z).max(1.0);
    let mut v = json!({
        "doubleSided": true,
        "pbrMetallicRoughness": {"baseColorFactor": [s.color.x, s.color.y, s.color.z, s.alpha], "metallicFactor": s.metal, "roughnessFactor": s.rough},
        "emissiveFactor": three(s.glow * (1.0 / most)),
        "extensions": {"KHR_materials_emissive_strength": {"emissiveStrength": most}},
    });
    let put = |at: &mut Value, i: Option<usize>| {
        if let Some(i) = i {
            *at = json!({"index": i})
        }
    };
    put(&mut v["pbrMetallicRoughness"]["baseColorTexture"], s.color_skin);
    put(&mut v["pbrMetallicRoughness"]["metallicRoughnessTexture"], s.rough_skin);
    put(&mut v["emissiveTexture"], s.glow_skin);
    put(&mut v["normalTexture"], s.bump_skin);
    // `put` leaves an empty place where there is no picture, which readers refuse.
    for of in ["emissiveTexture", "normalTexture"] {
        if v[of].is_null() {
            v.as_object_mut().map(|o| o.shift_remove(of));
        }
    }
    if let Some(p) = v["pbrMetallicRoughness"].as_object_mut() {
        p.retain(|_, v| !v.is_null())
    }
    if s.bump_skin.is_some() {
        v["normalTexture"]["scale"] = s.bump.into()
    }
    match s.see {
        See::Solid => {}
        See::Cut(at) => {
            v["alphaMode"] = "MASK".into();
            v["alphaCutoff"] = at.into()
        }
        See::Clear => v["alphaMode"] = "BLEND".into(),
    }
    if s.plain {
        v["extensions"]["KHR_materials_unlit"] = json!({})
    }
    if s.through > 0.0 {
        v["extensions"]["KHR_materials_transmission"] = json!({"transmissionFactor": s.through})
    }
    v
}

/// `#rrggbb` in linear light.
pub fn light_of([r, g, b]: [u8; 3]) -> V3 {
    let l = |v: u8| linear(v as f32 / 255.0);
    v3(l(r), l(g), l(b))
}
pub fn color_of(c: V3) -> [u8; 3] {
    [c.x, c.y, c.z].map(|v| (shown(v.clamp(0.0, 1.0)) * 255.0).round() as u8)
}
