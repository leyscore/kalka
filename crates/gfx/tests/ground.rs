// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use kalka_gfx::{Color, Gpu, Ground, Pattern, Rect, Scene, Spot, Text, picture_of};

const NIGHT: [f32; 4] = [0.043, 0.051, 0.102, 1.0];
const BLUES: [[f32; 4]; 4] = [[0.184, 0.357, 0.918, 1.0], [0.616, 0.718, 0.961, 1.0], [0.07, 0.07, 0.08, 1.0], [0.937, 0.937, 0.925, 1.0]];

fn all() -> [Ground; 13] {
    use Pattern::*;
    let g = |pattern, n: usize, settings| Ground { pattern, back: NIGHT, colors: BLUES[..n].to_vec(), settings, size: (360.0, 240.0), time: 2.0 };
    [
        g(Mesh, 4, [0.8, 0.1, 0.0, 0.0]),
        g(Grain, 4, [0.5, 0.5, 0.25, 0.0]),
        g(Warp, 4, [0.45, 1.0, 0.25, 0.8]),
        g(Swirl, 3, [4.0, 0.1, 0.2, 0.2]),
        g(Bands, 4, [3.0, 0.6, 0.0, 0.0]),
        g(Balls, 3, [10.0, 0.8, 0.0, 0.0]),
        g(Rays, 3, [0.3, 0.8, 0.4, 0.3]),
        g(Smoke, 2, [0.25, 0.65, 0.6, 0.0]),
        g(Border, 3, [0.1, 0.25, 0.75, 0.2]),
        g(Neuro, 2, [0.05, 0.3, 0.0, 0.0]),
        g(Waves, 1, [0.25, 0.5, 0.4, 0.1]),
        g(Spiral, 1, [0.5, 0.5, 0.0, 0.0]),
        g(Dither, 1, [2.0, 0.0, 0.0, 0.0]),
    ]
}

#[test]
fn each_pattern_draws_and_moves() {
    for g in all() {
        let one = picture_of(&g, 360, 240).expect("a picture");
        let first = &one[..4];
        assert!(one.chunks_exact(4).filter(|p| *p != first).count() > 2000, "{:?} is flat", g.pattern);
        let later = picture_of(&Ground { time: 3.0, ..g.clone() }, 360, 240).expect("a picture");
        assert_eq!(one != later, g.moves(), "{:?}", g.pattern);
        if let Ok(to) = std::env::var("KALKA_SHOTS") {
            image::save_buffer(format!("{to}/ground-{:?}.png", g.pattern), &one, 360, 240, image::ColorType::Rgba8).unwrap()
        }
    }
}

#[test]
fn it_is_drawn_at_its_place_among_the_rest() {
    let mut gpu = Gpu::plain((200, 100)).unwrap();
    let mut text = Text::new();
    let mut s = Scene::new(2.0);
    s.fill(Rect::new(0.0, 0.0, 100.0, 50.0), Color::WHITE);
    let red = Ground { pattern: Pattern::Mesh, back: [0.0; 4], colors: vec![[1.0, 0.0, 0.0, 1.0]], settings: [0.0; 4], size: (40.0, 20.0), time: 0.0 };
    s.ground(&red, Spot { to: [1.0, 0.0, 0.0, 1.0, 10.0, 10.0], radii: [10.0; 4], cut: None });
    // Turned a quarter: 40 by 20 becomes 20 by 40.
    s.ground(&red, Spot { to: [0.0, 1.0, -1.0, 0.0, 90.0, 5.0], radii: [0.0; 4], cut: Some((Rect::new(0.0, 0.0, 85.0, 50.0), 0.0)) });
    s.fill(Rect::new(25.0, 15.0, 5.0, 5.0), Color::BLACK);
    assert!(gpu.draw(&s, &mut text, Color::WHITE));
    let all = gpu.read().unwrap();
    let at = |x: usize, y: usize| <[u8; 4]>::try_from(&all[(y * 200 + x) * 4..][..4]).unwrap();
    let (red, white) = ([255, 0, 0, 255], [255, 255, 255, 255]);
    assert_eq!(at(60, 26), red);
    assert_eq!(at(21, 21), white, "its corner is round");
    assert_eq!(at(55, 35), [0, 0, 0, 255], "what comes after is over it");
    assert_eq!((at(142, 12), at(142, 88), at(142, 92), at(168, 40), at(172, 40)), (red, red, white, red, white));
}
