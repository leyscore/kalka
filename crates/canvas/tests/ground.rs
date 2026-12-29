// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Live backgrounds, behind the page of their artboard.
use kalka_canvas::{Camera, Canvas, Look, open_board};
use kalka_doc::{Doc, Id, name};
use kalka_gfx::{Color, Gpu, Scene, Text};
use kalka_shade::{Preset, Shade};
use std::sync::Arc;
use std::time::{Duration, Instant};

const RED: [f32; 4] = [1.0, 0.0, 0.0, 1.0];
const CLEAR: [f32; 4] = [0.0, 0.0, 1.0, 0.5];

fn plain(c: [f32; 4]) -> Shade {
    Shade { colors: vec![c], ..Preset::named("mesh-gradient").unwrap().shade() }
}
/// An artboard of 200 by 100, and a layer in it with a live background and a child.
fn doc(shade: &Shade, more: &str) -> (Doc, Id, Id) {
    let mut d = Doc::new();
    let html = format!(
        "<html><body><div data-kalka-id='b' style='left:0px;top:0px;width:200px;height:100px;background:#00ff00;position:absolute'><div data-kalka-id='g' style='width:100px;height:60px;border-radius:20px;background:#ffffff;margin-left:20px;{more}'><div style='width:20px;height:20px;margin-left:40px;background:#000000'></div></div></div></body></html>"
    );
    let (body, read) = d.read_page(&html);
    d.read_in_page(kalka_doc::Page { id: "p".into(), name: "Page".into(), file: "pages/p.html".into(), body, head: read.head, internal: false });
    let board = d.layers(body).next().unwrap();
    let ground = d.layers(board).next().unwrap();
    Shade::give(Some(shade), &mut d, ground);
    (d, body, ground)
}

struct Shown {
    canvas: Canvas,
    gpu: Gpu,
    look: Look,
}
impl Shown {
    fn new() -> Shown {
        Shown { canvas: Canvas::new(Arc::new(|_: &str| None), Arc::new(|| {})), gpu: Gpu::plain((200, 100)).unwrap(), look: Look::default() }
    }
    fn frame(&mut self, d: &Doc, body: Id) -> Vec<u8> {
        let cam = Camera { x: 0.0, y: 0.0, zoom: 1.0 };
        let start = Instant::now();
        self.canvas.set_look(d, &self.look);
        loop {
            let more = self.canvas.prepare(d, body, &cam, (200.0, 100.0), 1.0, &mut self.gpu);
            if !more && !self.canvas.is_busy() {
                break;
            }
            assert!(start.elapsed() < Duration::from_secs(20), "it never comes");
            std::thread::sleep(Duration::from_millis(5))
        }
        let mut scene = Scene::new(1.0);
        self.canvas.draw(&mut scene, 0.0, 0.0, Color::WHITE);
        self.gpu.draw(&scene, &mut Text::new(), Color::WHITE);
        self.gpu.read().unwrap()
    }
}
fn at(px: &[u8], x: usize, y: usize) -> [u8; 4] {
    px[(y * 200 + x) * 4..][..4].try_into().unwrap()
}
const GREEN: [u8; 4] = [0, 255, 0, 255];

#[test]
fn it_stands_between_its_layer_and_what_that_holds() {
    let (d, body, _) = doc(&plain(RED), "");
    let px = Shown::new().frame(&d, body);
    assert_eq!((at(&px, 40, 40), at(&px, 70, 10), at(&px, 150, 50)), ([255, 0, 0, 255], [0, 0, 0, 255], GREEN));
    assert_eq!(at(&px, 21, 1), GREEN, "its corners are those of the layer")
}

#[test]
fn what_is_under_shows_through() {
    let (d, body, _) = doc(&plain(CLEAR), "");
    let px = Shown::new().frame(&d, body);
    // Half blue over the white of the layer itself.
    let [r, g, b, a] = at(&px, 40, 40);
    assert!((126..=129).contains(&r) && (126..=129).contains(&g) && b == 255 && a == 255, "{:?}", at(&px, 40, 40));
    assert_eq!((at(&px, 70, 10), at(&px, 150, 50)), ([0, 0, 0, 255], GREEN))
}

#[test]
fn turned_or_where_there_can_be_no_hole_it_is_there_too() {
    let (d, body, _) = doc(&plain(RED), "transform:rotate(90deg)");
    // Around its middle, at 70 and 30: 60 wide and 100 high.
    let px = Shown::new().frame(&d, body);
    assert_eq!((at(&px, 70, 75), at(&px, 30, 30)), ([255, 0, 0, 255], GREEN));
    let (d, body, _) = doc(&plain(RED), "opacity:0.5");
    let [r, g, b, _] = at(&Shown::new().frame(&d, body), 40, 40);
    assert!((126..=129).contains(&r) && (126..=129).contains(&g) && b < 2)
}

#[test]
fn it_moves_until_the_person_wants_calm_and_follows_its_layer() {
    let (mut d, body, layer) = doc(&Shade { speed: 20.0, ..Preset::named("neuro-noise").unwrap().shade() }, "");
    let mut s = Shown::new();
    let one = s.frame(&d, body);
    assert_eq!(s.canvas.again_in(), Some(0.0));
    std::thread::sleep(Duration::from_millis(50));
    assert_ne!(s.frame(&d, body), one);
    s.look.calm = true;
    let still = s.frame(&d, body);
    assert_ne!(s.canvas.again_in(), Some(0.0));
    assert_eq!(s.frame(&d, body), still);
    d.begin("Shader");
    Shade::give(Some(&plain(RED)), &mut d, layer);
    d.commit();
    assert_eq!(at(&s.frame(&d, body), 40, 40), [255, 0, 0, 255]);
    d.begin("Shader");
    Shade::give(None, &mut d, layer);
    d.commit();
    assert!(d.attr(layer, name::KALKA_SHADER).is_empty());
    assert_eq!(at(&s.frame(&d, body), 40, 40), [255; 4])
}

#[test]
fn elsewhere_a_picture_stands_for_it() {
    let (d, body, _) = doc(&plain(RED), "");
    let board = d.layers(body).next().unwrap();
    let px = std::thread::Builder::new()
        .stack_size(moteur::STACK)
        .spawn(move || {
            let engine = moteur::Engine::new(|_| None);
            let page = open_board(&engine, &d, board, "");
            let mut px = vec![0; 200 * 100 * 4];
            page.paint(0, 0, 200, 100, 1.0, &mut px);
            px
        })
        .unwrap()
        .join()
        .unwrap();
    assert_eq!((at(&px, 40, 40), at(&px, 70, 10), at(&px, 21, 1)), ([255, 0, 0, 255], [0, 0, 0, 255], GREEN))
}

#[test]
fn a_zoom_left_and_found_again_is_drawn_once() {
    let (d, body, _) = doc(&plain(RED), "");
    let mut s = Shown::new();
    let mut prepare = |zoom: f32| {
        let more = s.canvas.prepare(&d, body, &Camera { x: 0.0, y: 0.0, zoom }, (200.0, 100.0), 1.0, &mut s.gpu);
        more || s.canvas.is_busy()
    };
    let settle = |prepare: &mut dyn FnMut(f32) -> bool| {
        let start = Instant::now();
        while prepare(8.0) {
            assert!(start.elapsed() < Duration::from_secs(5), "the same tiles are asked for without end");
            std::thread::sleep(Duration::from_millis(2))
        }
    };
    settle(&mut prepare);
    // The other zoom is taken once it has rested, and left before its tiles are there.
    prepare(1.0);
    std::thread::sleep(Duration::from_millis(150));
    prepare(1.0);
    settle(&mut prepare)
}
