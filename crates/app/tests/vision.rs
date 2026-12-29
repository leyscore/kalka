// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The canvas as someone color-blind sees it.
use kalka_app::{Command, Kalka, Msg, Tab};
use kalka_gfx::Vision;
use kalka_ui::{Harness, Key, Mods};
use std::sync::Arc;

fn calm(h: &mut Harness<Kalka>) {
    h.wait(0.2);
    std::thread::sleep(std::time::Duration::from_millis(130));
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    h.frame()
}

#[test]
fn the_design_changes_its_colours_and_the_app_does_not() {
    let mut d = kalka_files::blank();
    let board = kalka_files::add_artboard(&mut d, 0, "Colors", (0.0, 0.0, 600.0, 400.0));
    let all = ["#e5484d", "#30a46c", "#f5a524", "#0090ff", "#8e4ec6", "#ffffff"];
    let html: String = all.iter().enumerate().map(|(i, c)| format!("<div style=\"position:absolute;left:{}px;top:0;width:100px;height:400px;background:{c}\"></div>", i * 100)).collect();
    d.read_nodes(&html, board);
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, 1440.0, 900.0);
    if !h.open_gpu() {
        return;
    }
    calm(&mut h);
    let stage = kalka_app::Spots::of(&h.app, (1440.0, 900.0)).stage;
    let colors = |h: &mut Harness<Kalka>| -> Vec<[u8; 3]> {
        h.frame();
        let cam = h.app.now().edit.camera;
        let (w, _, px) = h.pixels().unwrap();
        let at = |x: f32, y: f32| {
            let i = ((y as u32 * w + x as u32) * 4) as usize;
            [px[i], px[i + 1], px[i + 2]]
        };
        let mut v: Vec<_> = (0..6).map(|i| cam.rect_to_view(kalka_ui::Rect::new(i as f32 * 100.0 + 50.0, 200.0, 0.0, 0.0))).map(|r| at(stage.x + r.x, stage.y + r.y)).collect();
        // A button of the app, blue.
        v.push(at(1374.0, 22.0));
        v
    };
    let whole = colors(&mut h);
    assert_eq!((whole[0], whole[5]), ([0xe5, 0x48, 0x4d], [255; 3]));
    let shot = |h: &mut Harness<Kalka>, name: &str| {
        if let Ok(to) = std::env::var("KALKA_SHOTS") {
            h.shot(&format!("{to}/vision-{name}.png"))
        }
    };
    h.send(Msg::Do(Command::See(Vision::NoColor)));
    let grey = colors(&mut h);
    // Within what rounding does.
    let same = |a: [u8; 3], b: [u8; 3]| a.iter().zip(b).all(|(a, b)| a.abs_diff(b) <= 1);
    assert!(grey[..6].iter().all(|c| same(*c, [c[0]; 3])), "{grey:?}");
    assert_eq!((grey[5], grey[6]), ([255; 3], whole[6]));
    h.send(Msg::Do(Command::See(Vision::NoGreen)));
    let seen = colors(&mut h);
    // Red and green are told apart by little else than how bright they are.
    assert!(seen[0][0].abs_diff(seen[0][1]) < 60 && seen[1][0].abs_diff(seen[1][1]) < 60, "{seen:?}");
    shot(&mut h, "no-green");
    h.click_text("Without green (deuteranopia)");
    h.frame();
    shot(&mut h, "ways");
    h.click_text("Without blue (tritanopia)");
    assert_eq!(h.app.vision, Vision::NoBlue);
    h.key(Key::Esc, Mods::NONE);
    let x = h.tipped("Show all colors").unwrap().center();
    h.click(x.0, x.1);
    assert_eq!(colors(&mut h), whole);
    h.app.own.prefs.set(|p| p.theme = kalka_prefs::Theme::Light);
    h.send(Msg::Do(Command::See(Vision::NoRed)));
    shot(&mut h, "light")
}
