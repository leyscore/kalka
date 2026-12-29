// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! An object that moves, put at a moment of its movement.
use image::ExtendedColorType::Rgba8;
use image::codecs::webp::WebPEncoder;
use kalka_canvas::{Camera, Canvas, long_of};
use kalka_doc::{Doc, Id};
use kalka_gfx::{Color, Gpu, Scene, Text};
use std::sync::Arc;
use std::time::{Duration, Instant};

const RED: [u8; 4] = [255, 0, 0, 255];
const BLUE: [u8; 4] = [0, 0, 255, 255];

/// Red for a tenth of a second, then blue for as long.
fn film() -> Vec<u8> {
    let chunk = |name: &[u8], data: &[u8]| [name, &(data.len() as u32).to_le_bytes(), data, &vec![0; data.len() % 2]].concat();
    let mut body = [b"WEBP".to_vec(), chunk(b"VP8X", &[0x12, 0, 0, 0, 3, 0, 0, 3, 0, 0]), chunk(b"ANIM", &[0; 6])].concat();
    for color in [RED, BLUE] {
        let mut one = vec![];
        WebPEncoder::new_lossless(&mut one).encode(&color.repeat(16), 4, 4, Rgba8).unwrap();
        body.extend(chunk(b"ANMF", &[&[0, 0, 0, 0, 0, 0, 3, 0, 0, 3, 0, 0, 100, 0, 0, 3], &one[12..]].concat()))
    }
    chunk(b"RIFF", &body)
}

/// What the middle of each layer shows, once it is `want` or after a while.
fn shows(c: &mut Canvas, gpu: &mut Gpu, d: &Doc, body: Id, want: [[u8; 4]; 2]) {
    let start = Instant::now();
    loop {
        c.prepare(d, body, &Camera { x: 0.0, y: 0.0, zoom: 1.0 }, (200.0, 100.0), 1.0, gpu);
        let mut scene = Scene::new(1.0);
        c.draw(&mut scene, 0.0, 0.0, Color::WHITE);
        gpu.draw(&scene, &mut Text::new(), Color::WHITE);
        let px = gpu.read().unwrap();
        let got = [40, 140].map(|x| <[u8; 4]>::try_from(&px[(40 * 200 + x) * 4..][..4]).unwrap());
        if got == want {
            return;
        }
        assert!(start.elapsed() < Duration::from_secs(10), "{got:?} is not {want:?}");
        std::thread::sleep(Duration::from_millis(3))
    }
}

#[test]
fn a_layer_is_put_at_a_moment_and_let_go() {
    assert_eq!(long_of(&film()), Some(Duration::from_millis(200)));
    let mut d = Doc::new();
    let img = |x| format!("<img data-kalka-solid='{{}}' src='../assets/images/m.webp' style='position:absolute;left:{x}px;top:0;width:80px;height:80px'>");
    let html = format!("<html><body><div data-kalka-id='b' style='position:absolute;left:0;top:0;width:200px;height:100px;background:#0f0'>{}{}</div></body></html>", img(0), img(100));
    let (body, read) = d.read_page(&html);
    d.read_in_page(kalka_doc::Page { id: "p".into(), name: "Page".into(), file: "pages/p.html".into(), body, head: read.head, internal: false });
    let board = d.layers(body).next().unwrap();
    let both: Vec<Id> = d.layers(board).collect();
    let Ok(mut gpu) = Gpu::plain((200, 100)) else { return };
    let mut c = Canvas::new(Arc::new(|_: &str| Some(film().into())), Arc::new(|| {}));
    let ms = |n| Some(Duration::from_millis(n));
    // The same file, each at its own moment; back too, and past the end.
    for (a, b, want) in [(50, 150, [RED, BLUE]), (150, 50, [BLUE, RED]), (99, 0, [RED, RED]), (350, 100, [BLUE, BLUE])] {
        c.place_movie(&d, both[0], ms(a));
        c.place_movie(&d, both[1], ms(b));
        shows(&mut c, &mut gpu, &d, body, want)
    }
    // One goes on by itself, the other stays.
    c.place_movie(&d, both[0], None);
    for want in [RED, BLUE, RED] {
        shows(&mut c, &mut gpu, &d, body, [want, BLUE])
    }
}

/// Where a layer ends between two pixels, or is seen at another scale than it was drawn at, what is behind the
/// artboard does not show around it.
#[test]
fn nothing_dark_shows_around_a_film() {
    let Ok(mut gpu) = Gpu::plain((200, 200)) else { return };
    let mut worst = vec![];
    for (at, zoom) in [(20.0, 1.0), (20.3, 1.0), (20.5, 1.0), (20.7, 1.0), (20.25, 1.37), (20.4, 0.83), (33.1, 1.9)] {
        let mut d = Doc::new();
        let html = format!("<html><body><div data-kalka-id='b' style='position:absolute;left:0;top:0;width:400px;height:400px;background:#fff'><img data-kalka-lottie='{{}}' src='../assets/images/m.webp' style='position:absolute;left:{at}px;top:{at}px;width:60.4px;height:60.4px'></div></body></html>");
        let (body, read) = d.read_page(&html);
        d.read_in_page(kalka_doc::Page { id: "p".into(), name: "Page".into(), file: "pages/p.html".into(), body, head: read.head, internal: false });
        let img = d.layers(d.layers(body).next().unwrap()).next().unwrap();
        let mut c = Canvas::new(Arc::new(|_: &str| Some(film().into())), Arc::new(|| {}));
        c.place_movie(&d, img, Some(Duration::from_millis(50)));
        let start = Instant::now();
        // Drawn at one zoom, then seen at the next ones before it is drawn again.
        let mut drawn = false;
        for turn in 0.. {
            let seen = if drawn { zoom * (1.0 + 0.013 * (turn % 9) as f32) } else { zoom };
            c.prepare(&d, body, &Camera { x: 0.0, y: 0.0, zoom: seen }, (200.0, 200.0), 1.0, &mut gpu);
            let mut scene = Scene::new(1.0);
            c.draw(&mut scene, 0.0, 0.0, Color::WHITE);
            gpu.draw(&scene, &mut Text::new(), Color(0x0000_00ff));
            let px = gpu.read().unwrap();
            let middle = (((at + 30.0) * seen) as usize * 201) * 4;
            drawn |= px[middle..][..4] == RED;
            if drawn {
                let low = px.as_chunks::<4>().0.iter().map(|p| p[0]).min().unwrap();
                if low < 250 {
                    worst.push((at, zoom, seen, low));
                    break;
                }
            }
            if start.elapsed() > Duration::from_millis(1200) {
                assert!(drawn, "the film never came");
                break;
            }
            std::thread::sleep(Duration::from_millis(3))
        }
    }
    assert!(worst.is_empty(), "{worst:?}")
}
