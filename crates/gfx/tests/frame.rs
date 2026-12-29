// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Draws without a window and looks at the pixels.
use kalka_gfx::*;

fn at(p: &[u8], w: u32, x: u32, y: u32) -> [u8; 4] {
    let i = ((y * w + x) * 4) as usize;
    p[i..i + 4].try_into().unwrap()
}

#[test]
fn a_frame_shows_what_the_scene_says() {
    let Ok(mut gpu) = Gpu::plain((400, 240)) else {
        eprintln!("no graphics card here, not even a software one");
        return;
    };
    let mut text = Text::new();
    let mut s = Scene::new(2.0);
    s.fill(Rect::new(0.0, 0.0, 20.0, 20.0), Color(0x2f5beaff));
    s.rounded(Rect::new(30.0, 0.0, 40.0, 40.0), [10.0; 4], Color(0xffffffff), 1.0, Color(0xff0000ff));
    s.shadow(Rect::new(90.0, 10.0, 40.0, 30.0), 8.0, 12.0, Color(0x000000ff));
    s.gradient(Rect::new(140.0, 0.0, 20.0, 60.0), [0.0; 4], (Color::WHITE, Color::BLACK), 0.0, Color::CLEAR);
    s.line((5.0, 50.0), (60.0, 58.0), Line { width: 1.0, color: Color(0xbb8cffff), dash: (4.0, 3.0) });
    s.outline(Rect::new(5.0, 65.0, 50.0, 10.0), Line { width: 1.0, color: Color(0x2f5beaff), dash: (0.0, 0.0) });
    let half: Vec<u8> = (0..64 * 64).flat_map(|i| if i % 64 < 32 { [0, 255, 0, 255] } else { [0, 0, 0, 0] }).collect();
    let p = gpu.add(64, 64, &half).unwrap();
    s.image(Rect::new(170.0, 0.0, 32.0, 32.0), p, 0.0, 1.0);
    for (i, face) in [Face::Regular, Face::Medium, Face::Semibold, Face::Display].into_iter().enumerate() {
        let w = text.words("Components, Été 東京", Type { size: 13.0, face }, 0.0);
        text.draw(&mut s, &w, 5.0, 90.0 + i as f32 * 9.0, Color(0xededf0ff));
    }
    text.drawing(&mut s, 1, Rect::new(170.0, 40.0, 16.0, 16.0), Color::WHITE, |side| {
        let k = side / 240.0;
        Path::stroke(&[(50.0 * k, 120.0 * k), (100.0 * k, 170.0 * k), (190.0 * k, 70.0 * k)], 15.0 * k)
    });
    // A menu over what is declared after it.
    s.set_level(1);
    s.fill(Rect::new(150.0, 100.0, 10.0, 10.0), Color(0x00ff00ff));
    s.set_level(0);
    s.fill(Rect::new(150.0, 100.0, 20.0, 10.0), Color(0xff0000ff));

    assert!(gpu.draw(&s, &mut text, Color(0x212123ff)));
    let px = gpu.read().unwrap();
    if let Ok(out) = std::env::var("KALKA_SHOT") {
        image::save_buffer(out, &px, 400, 240, image::ColorType::Rgba8).unwrap()
    }
    assert_eq!(at(&px, 400, 10, 10), [0x2f, 0x5b, 0xea, 255]);
    assert_eq!(at(&px, 400, 45, 45), [0x21, 0x21, 0x23, 255]);
    assert_eq!(at(&px, 400, 100, 40), [255; 4]);
    assert_eq!(at(&px, 400, 100, 0), [255, 0, 0, 255]);
    assert_eq!(at(&px, 400, 60, 0), [0x21, 0x21, 0x23, 255], "the corner is cut");
    assert_eq!(at(&px, 400, 350, 10), [0, 255, 0, 255]);
    assert_eq!(at(&px, 400, 395, 10), [0x21, 0x21, 0x23, 255]);
    assert_eq!(at(&px, 400, 305, 205), [0, 255, 0, 255], "the higher level covers");
    assert_eq!(at(&px, 400, 335, 205), [255, 0, 0, 255]);
}

#[test]
fn pictures_live_through_a_larger_texture() {
    let Ok(mut gpu) = Gpu::plain((8, 8)) else { return };
    let red = [255u8, 0, 0, 255].repeat(1024 * 1024);
    let blue = [0u8, 0, 255, 255].repeat(1024 * 1024);
    let first = gpu.add(1024, 1024, &red).unwrap();
    let second = gpu.add(1024, 1024, &blue).unwrap();
    assert!(gpu.picture_megabytes() >= 8);
    let mut s = Scene::new(1.0);
    s.image(Rect::new(0.0, 0.0, 4.0, 8.0), first, 0.0, 1.0);
    s.image(Rect::new(4.0, 0.0, 4.0, 8.0), second, 0.0, 1.0);
    gpu.draw(&s, &mut Text::new(), Color::BLACK);
    let px = gpu.read().unwrap();
    assert_eq!(at(&px, 8, 1, 4), [255, 0, 0, 255]);
    assert_eq!(at(&px, 8, 6, 4), [0, 0, 255, 255]);
    gpu.most_layers = 2;
    assert!(gpu.add(1024, 1024, &red).is_none());
    gpu.free(first);
    assert!(gpu.add(300, 300, &red[..300 * 300 * 4]).is_some());
}

#[test]
fn a_part_of_the_window_can_be_looked_at() {
    let Ok(mut gpu) = Gpu::plain((100, 60)) else { return };
    let mut s = Scene::new(1.0);
    s.fill(Rect::new(0.0, 0.0, 50.0, 60.0), Color(0x2f5beaff));
    s.fill(Rect::new(50.0, 0.0, 50.0, 60.0), Color(0xff8000ff));
    gpu.draw(&s, &mut Text::new(), Color::BLACK);
    let mut look = |at| {
        gpu.look_at(at, 5);
        let start = std::time::Instant::now();
        loop {
            if let Some(g) = gpu.glimpse() {
                break g;
            }
            assert!(start.elapsed().as_secs() < 20, "it never came");
            std::thread::sleep(std::time::Duration::from_millis(1))
        }
    };
    let g = look((50, 30));
    assert_eq!((g.pixel(-1, 0), g.pixel(0, 0), g.pixel(3, 0)), (Some(Color(0x2f5beaff)), Some(Color(0xff8000ff)), None));
    // Past the edge of the window there is only its ground.
    assert_eq!(look((99, 59)).pixel(2, 2), Some(Color::BLACK));
}

#[test]
fn a_picture_turns_into_another_without_showing_what_is_behind() {
    let Ok(mut gpu) = Gpu::plain((80, 40)) else { return };
    let mut one = |c: [u8; 4]| gpu.add(20, 20, &c.repeat(400)).unwrap();
    let (red, blue, veil) = (one([255, 0, 0, 255]), one([0, 0, 255, 255]), one([0, 0, 0, 128]));
    let mut s = Scene::new(1.0);
    // They cover each other from 10 to 20.
    s.blend([(Rect::new(0.0, 0.0, 20.0, 20.0), red, 0.5), (Rect::new(10.0, 0.0, 20.0, 20.0), blue, 0.5)]);
    s.blend([(Rect::new(40.0, 0.0, 20.0, 20.0), veil, 0.25), (Rect::new(40.0, 0.0, 20.0, 20.0), veil, 0.75)]);
    assert!(gpu.draw(&s, &mut Text::new(), Color::WHITE));
    let px = gpu.read().unwrap();
    let near = |x: u32, c: [u8; 3]| at(&px, 80, x, 10).iter().zip(c).all(|(a, b)| a.abs_diff(b) <= 2);
    assert!(near(5, [255, 128, 128]) && near(15, [128, 0, 128]) && near(25, [128, 128, 255]) && near(35, [255; 3]));
    assert!(near(50, [127; 3]), "what is half clear stays as it is")
}
