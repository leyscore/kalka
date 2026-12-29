// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use kalka_solid::{Finish, Look, Motion, Of, Ready, Shape, Solid, Trouble, film, pack, read, v3, write};
use std::sync::atomic::AtomicBool;

fn draw(m: &kalka_solid::Model, look: &Look, n: usize) -> Vec<u8> {
    Ready::new(m).draw(look, n, n, &AtomicBool::new(false)).expect("a picture")
}
fn at(p: &[u8], n: usize, x: usize, y: usize) -> &[u8] {
    &p[(y * n + x) * 4..][..4]
}

#[test]
fn a_shape_is_drawn_whole_on_nothing_and_the_same_each_time() {
    for s in Shape::ALL {
        for lens in [0.0, 30.0, 90.0] {
            let look = Look { lens, turn: [33.0, 120.0, 10.0], ..Look::default() };
            let p = draw(&s.model(), &look, 64);
            assert_eq!(p, draw(&s.model(), &look, 64));
            let edge = (0..64).flat_map(|i| [(i, 0), (i, 63), (0, i), (63, i)]);
            assert!(edge.clone().all(|(x, y)| at(&p, 64, x, y)[3] == 0), "{s:?} is cut");
            assert!(p.chunks(4).filter(|p| p[3] == 255).count() > 300, "{s:?} is there")
        }
    }
}

#[test]
fn it_turns_the_way_css_does() {
    // A small thing in front of a big one shows which side comes forward.
    let obj = b"v 0 0 1\nv .1 0 1\nv 0 .1 1\nv 0 0 -1\nv .1 0 -1\nv 0 .1 -1\nf 1 2 3\n";
    let m = read("a.obj", obj, &|_| None).expect("a face");
    // `centered` keeps the face alone in the middle: turn a point by hand instead.
    assert_eq!(m.faces(), 1);
    let t = |x, y, z| kalka_solid::M4::turned([x, y, z]);
    let near = |a: kalka_solid::V3, b: kalka_solid::V3| assert!((a - b).len() < 1e-4, "{a:?} {b:?}");
    // rotateY(90deg): what faces us goes to the right. rotateX(90deg): it goes down, on a screen up. rotateZ: clockwise.
    near(t(0.0, 90.0, 0.0).on(v3(0.0, 0.0, 1.0)), v3(1.0, 0.0, 0.0));
    near(t(90.0, 0.0, 0.0).on(v3(0.0, 0.0, 1.0)), v3(0.0, 1.0, 0.0));
    near(t(0.0, 0.0, 90.0).on(v3(0.0, 1.0, 0.0)), v3(1.0, 0.0, 0.0));
}

#[test]
fn what_is_written_is_read_again() {
    let mut m = Shape::Knot.model();
    m.skins.push(kalka_solid::Skin { w: 2, h: 1, pixels: vec![[255, 0, 0, 255], [0, 0, 255, 128]] });
    m.stuffs[0].color_skin = Some(0);
    m.stuffs[0].metal = 0.25;
    let back = read("a.glb", &write(&m), &|_| None).expect("ours");
    assert_eq!(back.faces(), m.faces());
    assert_eq!(back.skins, m.skins);
    assert_eq!((back.stuffs[0].metal, back.stuffs[0].color_skin), (0.25, Some(0)));
    assert!(back.meshes[0].at.iter().zip(&m.meshes[0].at).all(|(a, b)| (*a - *b).len() < 1e-4))
}

#[test]
fn an_obj_brings_its_colours_and_an_stl_stands_up() {
    let obj = b"mtllib my colours.mtl\nv 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nusemtl red\nf 1 2 3 4\nf -4/1/1 -3 -2\n";
    let m = read("a.OBJ", obj, &|n| (n == "my colours.mtl").then(|| b"newmtl red\nKd 1 0 0\nmap_Kd gone.png\n".to_vec())).expect("read");
    assert_eq!(m.faces(), 3);
    assert_eq!(m.stuffs[m.meshes[0].stuff].color, v3(1.0, 0.0, 0.0));
    let stl = "solid a\nfacet normal 0 0 0\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 0 5\nendloop\nendfacet\nendsolid";
    let s = read("a.stl", stl.as_bytes(), &|_| None).expect("read").size();
    assert!(s.y > s.x && s.z == 0.0, "{s:?}")
}

#[test]
fn a_file_that_lies_is_refused_without_a_fall() {
    let good = write(&Shape::Pyramid.model());
    // Every byte of the text and a few of the numbers, one at a time.
    for i in 0..good.len() {
        for v in [0, 0xFF, b'9', good[i] ^ 0x10] {
            let mut b = good.clone();
            b[i] = v;
            let _ = read("a.glb", &b, &|_| None);
        }
        let _ = read("a.glb", &good[..i], &|_| None);
        let _ = read("a.stl", &good[..i], &|_| None);
    }
    assert_eq!(read("a.png", b"\x89PNG", &|_| None).unwrap_err(), Trouble::Unreadable);
    assert_eq!(read("a.obj", b"", &|_| None).unwrap_err(), Trouble::Empty);
    let far = r#"{"asset":{"version":"2.0"},"buffers":[{"uri":"a%20b.bin","byteLength":4}]}"#;
    assert_eq!(read("a.gltf", far.as_bytes(), &|_| None).unwrap_err(), Trouble::Missing("a b.bin".into()));
    let packed = r#"{"asset":{"version":"2.0"},"extensionsRequired":["KHR_draco_mesh_compression"]}"#;
    assert_eq!(read("a.gltf", packed.as_bytes(), &|_| None).unwrap_err(), Trouble::Packed);
    // A tree that bites its tail.
    let ring = r#"{"asset":{"version":"2.0"},"scenes":[{"nodes":[0]}],"nodes":[{"children":[1]},{"children":[0]}]}"#;
    assert_eq!(read("a.gltf", ring.as_bytes(), &|_| None).unwrap_err(), Trouble::Empty)
}

#[test]
fn a_layer_keeps_what_was_changed() {
    let look = Look { turn: [1.5, -200.0, 0.0], finish: Finish::Glass, color: Some([1, 200, 30]), shadow: 0.5, light: [10.0, 20.0], ..Look::default() };
    let s = Solid { of: Of::File("../assets/models/a.glb".into()), look };
    assert_eq!(Solid::read(&s.write()), Some(s));
    let plain = Solid { of: Of::Shape(Shape::Ring), look: Look::default() };
    assert_eq!(plain.write(), r#"{"of":"ring","turn":[-20.0,-30.0,0.0]}"#);
    assert_eq!(Solid::read(r#"{"of":"ring","lens":1e30,"zoom":-4,"color":"red"}"#).map(|s| (s.look.lens, s.look.zoom, s.look.color)), Some((90.0, 0.1, None)));
    assert_eq!(Solid::read("{}"), None)
}

/// A square beside another, in two files: one goes right then up, held by a bone, and the other opens.
fn moving() -> (String, Vec<u8>) {
    let mut bin: Vec<u8> = vec![];
    let mut views = vec![];
    let mut lists = vec![];
    let mut add = |v: &[f32], kind: &str, wide: usize| {
        views.push(serde_json::json!({"buffer": 0, "byteOffset": bin.len(), "byteLength": v.len() * 4}));
        lists.push(serde_json::json!({"bufferView": views.len() - 1, "componentType": 5126, "count": v.len() / wide, "type": kind}));
        bin.extend(v.iter().flat_map(|v| v.to_le_bytes()));
        lists.len() - 1
    };
    let square = [0., 0., 0., 1., 0., 0., 1., 1., 0., 0., 0., 0., 1., 1., 0., 0., 1., 0.];
    let at = add(&square, "VEC3", 3);
    let wider = add(&square.map(|v| v * 0.5), "VEC3", 3);
    let hold = add(&[0.0; 24], "VEC4", 4);
    let by = add(&[1.0, 0.0, 0.0, 0.0].repeat(6), "VEC4", 4);
    let times = add(&[0.0, 1.0, 2.0], "SCALAR", 1);
    let goes = add(&[0., 0., 0., 4., 0., 0., 4., 4., 0.], "VEC3", 3);
    let opens = add(&[0., 0., 0., 0., 0., 0., 0., 1., 0.], "SCALAR", 1);
    let json = serde_json::json!({
        "asset": {"version": "2.0"}, "buffers": [{"uri": "a.bin", "byteLength": bin.len()}], "bufferViews": views, "accessors": lists,
        "scenes": [{"nodes": [0, 1, 2]}],
        "nodes": [{"name": "bone"}, {"mesh": 0, "skin": 0}, {"mesh": 1, "translation": [-2, 0, 0]}],
        "skins": [{"joints": [0]}],
        "meshes": [
            {"primitives": [{"attributes": {"POSITION": at, "JOINTS_0": hold, "WEIGHTS_0": by}}]},
            {"primitives": [{"attributes": {"POSITION": at}, "targets": [{"POSITION": wider}]}]}
        ],
        "animations": [{"name": "Go", "samplers": [{"input": times, "output": goes}, {"input": times, "output": opens, "interpolation": "CUBICSPLINE"}], "channels": [
            {"sampler": 0, "target": {"node": 0, "path": "translation"}}, {"sampler": 1, "target": {"node": 2, "path": "weights"}}]}],
    });
    (json.to_string(), bin)
}
/// Which part of a picture has something: left, top, right, bottom.
fn filled(p: &[u8], n: usize) -> [usize; 4] {
    let on = (0..n * n).filter(|i| p[i * 4 + 3] > 128).map(|i| (i % n, i / n));
    on.fold([n, n, 0, 0], |b, (x, y)| [b[0].min(x), b[1].min(y), b[2].max(x), b[3].max(y)])
}

#[test]
fn a_file_that_moves_plays_and_stays_in_its_picture() {
    let (json, bin) = moving();
    let beside = |n: &str| (n == "a.bin").then(|| bin.clone());
    let one = pack(json.as_bytes(), &beside).expect("one file");
    let mut r = Ready::new(&read("a.glb", &one, &|_| None).expect("packed"));
    assert_eq!((r.clips().len(), &*r.clips()[0].name, r.clips()[0].long), (1, "Go", 2.0));
    let look = Look { turn: [0.0; 3], lens: 0.0, motion: Motion::Clip(0), ..Look::default() };
    const N: usize = 96;
    let mut seen = |t| {
        let l = r.moment(&look, t);
        filled(&r.draw(&l, N, N, &AtomicBool::new(false)).expect("drawn"), N)
    };
    let (a, b, c, d) = (seen(0.0), seen(0.25), seen(0.5), seen(1.0));
    // The bone takes the first to the right, half way in half the time, then up. The scale stays the same.
    let right = |v: f32| (v - a[2] as f32) / (c[2] as f32 - a[2] as f32);
    assert!((right(b[2] as f32) - 0.5).abs() < 0.04, "{a:?} {b:?} {c:?}");
    assert_eq!((c[2], a[0]), (d[2], c[0]));
    assert!(d[1] < c[1] && [a, b, c, d].iter().all(|b| b[0] > 0 && b[1] > 0 && b[2] < N - 1 && b[3] < N - 1), "{d:?}");
    let still = AtomicBool::new(true);
    assert!(film(&mut r, &look, N, N, &still, &|_| {}).is_none(), "it stops when asked");
    still.store(false, std::sync::atomic::Ordering::Relaxed);
    let made = film(&mut r, &Look { speed: 2.0, ..look.clone() }, N, N, &still, &|_| {}).expect("a film");
    let mut f = image::codecs::webp::WebPDecoder::new(std::io::Cursor::new(&made)).expect("a webp");
    assert!(f.has_animation() && image::ImageDecoder::dimensions(&f) == (N as u32, N as u32));
    f.set_background_color(image::Rgba([0; 4])).expect("clear");
    let all: Vec<_> = image::AnimationDecoder::into_frames(f).map(|f| f.expect("a frame")).collect();
    assert_eq!(all.len(), 24, "one second at twice the speed");
    let long: f32 = all.iter().map(|f| f.delay().numer_denom_ms()).map(|(a, b)| a as f32 / b as f32).sum();
    assert!((long - 1000.0).abs() < 1.0, "{long}");
    let near = |a: [usize; 4], b: [usize; 4]| a.iter().zip(b).all(|(a, b)| a.abs_diff(b) <= 1);
    assert!(near(filled(all[12].buffer(), N), c) && near(filled(all[0].buffer(), N), a), "each picture is on its own");
    assert!(film(&mut r, &Look { motion: Motion::Clip(7), ..look }, N, N, &still, &|_| {}).is_none())
}

#[test]
fn a_movement_that_lies_is_left_out_without_a_fall() {
    let (json, bin) = moving();
    let one = pack(json.as_bytes(), &|_| Some(bin.clone())).expect("one file");
    let text = 20 + u32::from_le_bytes([one[12], one[13], one[14], one[15]]) as usize;
    for i in (20..text).chain((text..one.len()).step_by(3)) {
        for v in [b'9', 0xFF, one[i] ^ 0x10] {
            let mut b = one.clone();
            b[i] = v;
            let Ok(m) = read("a.glb", &b, &|_| None) else { continue };
            let mut r = Ready::new(&m);
            for t in [0.0, 0.3, 1.0] {
                r.moment(&Look { motion: Motion::Clip(0), ..Look::default() }, t);
            }
        }
    }
}

#[test]
fn a_movement_is_kept_with_its_object() {
    for (motion, speed) in [(Motion::Turn, 1.5), (Motion::Clip(3), 1.0), (Motion::Still, 1.0)] {
        let s = Solid { of: Of::Shape(Shape::ALL[0]), look: Look { motion, speed, ..Look::default() } };
        assert_eq!(Solid::read(&s.write()), Some(s))
    }
}
