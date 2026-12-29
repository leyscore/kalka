// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Emojis, from small fonts made for this (`emoji/make.py`): none of the computer's is needed.
use kalka_gfx::*;
use std::rc::Rc;

const SHAPES: &[u8] = include_bytes!("emoji/shapes.ttf");
const SHADES: &[u8] = include_bytes!("emoji/shades.ttf");
const PICTURES: &[u8] = include_bytes!("emoji/pictures.ttf");
const UI: Type = Type { size: 20.0, face: Face::Regular };

/// A line drawn on black, its baseline at 100 points: the pixel at a place in points.
fn drawn(font: &'static [u8], words: &str, font_size: f32, scale: f32, color: Color) -> Option<impl Fn(f32, f32) -> [u8; 3]> {
    let side = (700.0 * scale) as u32;
    let mut gpu = Gpu::plain((side, side)).ok()?;
    let mut text = Text::with_emojis(font);
    let mut s = Scene::new(scale);
    // Once for the font, once for the drawing, and the one that shows it.
    for _ in 0..3 {
        s.clear(scale);
        let w = text.words(words, Type { size: font_size, face: Face::Regular }, 0.0);
        text.draw(&mut s, &w, 0.0, 600.0, color);
        text.emojis_came(true);
    }
    gpu.draw(&s, &mut text, Color::BLACK);
    let p = gpu.read()?;
    Some(move |x: f32, y: f32| {
        let i = (((600.0 + y) * scale) as usize * side as usize + (x * scale) as usize) * 4;
        [p[i], p[i + 1], p[i + 2]]
    })
}
fn ready(font: &'static [u8]) -> Text {
    let mut t = Text::with_emojis(font);
    t.emojis_came(true);
    t
}

#[test]
fn shapes_and_pictures_come_in_their_colours() {
    for font in [SHAPES, PICTURES] {
        let Some(at) = drawn(font, "😀👍👍🏿", 20.0, 1.0, Color::WHITE) else { return };
        // The square goes from 0.1 to 1.1 em, and from 0.1 em under the baseline.
        assert_eq!([at(12.0, -8.0), at(36.0, -8.0), at(60.0, -8.0)], [[255, 0, 0], [0, 255, 0], [0, 0, 255]]);
        assert_eq!([at(3.0, 0.0), at(21.0, -17.0), at(0.0, -8.0), at(23.0, -8.0), at(12.0, 3.0), at(12.0, -19.0)], [[255, 0, 0], [255, 0, 0], [0; 3], [0; 3], [0; 3], [0; 3]]);
    }
}

#[test]
fn shades_go_from_one_colour_to_the_other() {
    let Some(at) = drawn(SHADES, "😀👍👍🏿", 100.0, 1.0, Color::WHITE) else { return };
    let ([r0, g, b0], [r1, _, b1]) = (at(12.0, -40.0), at(108.0, -40.0));
    assert!(r0 > 245 && b0 < 10 && g == 0 && r1 < 10 && b1 > 245, "{r0} {b0} {r1} {b1}");
    let half = at(60.0, -40.0);
    assert!((125..=130).contains(&half[0]) && (125..=130).contains(&half[2]), "{half:?}");
    // Only what both squares cover.
    assert_eq!([at(180.0, -70.0), at(180.0, -20.0), at(180.0, -120.0)], [[0, 255, 0], [0; 3], [0; 3]]);
    let (mid, edge) = (at(300.0, -40.0), at(300.0, -88.0));
    assert!(mid[0] > 245 && edge[2] > 240, "{mid:?} {edge:?}");
}

#[test]
fn one_too_large_is_enlarged_and_never_missing() {
    let Some(at) = drawn(SHAPES, "😀", 250.0, 2.0, Color::WHITE) else { return };
    assert_eq!([at(150.0, -100.0), at(30.0, 20.0), at(270.0, -220.0)], [[255, 0, 0]; 3]);
    assert_eq!([at(20.0, 0.0), at(150.0, 30.0), at(150.0, -230.0), at(280.0, -100.0)], [[0; 3]; 4]);
}

#[test]
fn faded_words_fade_them_too() {
    let Some(at) = drawn(PICTURES, "😀", 20.0, 1.0, Color::WHITE.fade(0.5)) else { return };
    assert!((126..=129).contains(&at(12.0, -8.0)[0]));
}

#[test]
fn a_sequence_is_one_drawing_for_the_caret() {
    let mut t = ready(SHAPES);
    for one in ["😀", "👍🏿", "👩\u{200d}👧", "🇫🇷"] {
        let line = format!("a{one}b");
        let w = t.words(&line, UI, 0.0);
        let at: Vec<usize> = w.stops.iter().map(|s| s.0).collect();
        assert_eq!(at, [0, 1, 1 + one.len(), line.len()], "{one}");
        assert!((w.x_of(1 + one.len()) - w.x_of(1) - 24.0).abs() < 0.01, "{one}");
    }
    // Two flags are two, and so are two smiles.
    assert_eq!(t.words("🇫🇷🇫🇷😀😀", UI, 0.0).stops.len(), 5);
}

#[test]
fn words_keep_their_place_until_the_font_is_here() {
    let mut t = Text::with_emojis(SHAPES);
    let (before, plain) = (t.words("a😀b", UI, 0.0), t.words("ab", UI, 0.0));
    assert!(t.awaits());
    assert_eq!(before.stops.len(), 4);
    assert!((before.width - plain.width - 25.0).abs() < 0.2);
    assert!(t.emojis_came(true));
    let after = t.words("a😀b", UI, 0.0);
    assert!((after.width - plain.width - 24.0).abs() < 0.2);
    assert!(Rc::ptr_eq(&plain, &t.words("ab", UI, 0.0)), "the others are not worked out again");
    assert!(!t.awaits());
}

#[test]
fn nothing_is_asked_before_the_first_one() {
    let mut t = Text::new();
    t.words("Components, Été, → ✓ 12 # ©", UI, 0.0);
    assert!(!t.awaits() && !t.emojis_came(true));
}

#[test]
fn a_file_that_is_no_font_leaves_the_words() {
    let mut t = ready(b"not a font");
    let w = t.words("a😀", UI, 0.0);
    assert_eq!(w.stops.last(), Some(&(5, w.width)));
    assert!(!t.awaits());
}
