// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The Export section, as it looks. `KALKA_SHOTS=folder` keeps pictures.
use kalka_app::{Kalka, Tab};
use kalka_prefs::Theme;
use kalka_ui::Harness;
use std::sync::Arc;

const PAGE: &str = "<div data-kalka-name=Home style='position: relative; width: 640px; height: 480px; background-color: #ffffff'>\
<div data-kalka-name=Card style='position: absolute; left: 40px; top: 40px; width: 290px; height: 160px; background-color: #6c5ce7; border-radius: 16px'><p style='color: white; font-size: 24px; padding: 20px'>Hello there</p></div></div>";

fn calm(h: &mut Harness<Kalka>) {
    for _ in 0..12 {
        h.wait(0.2);
        std::thread::sleep(std::time::Duration::from_millis(25))
    }
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    h.frame()
}

#[test]
fn files_are_added_changed_and_previewed() {
    let mut d = kalka_files::blank();
    let body = d.pages()[0].body;
    d.read_nodes(PAGE, body);
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let light = std::env::var("KALKA_LIGHT").is_ok();
    k.own.prefs.set(|p| p.theme = if light { Theme::Light } else { Theme::Dark });
    let mut h = Harness::new(k, 1440.0, 1300.0);
    if !h.open_gpu() {
        return;
    }
    let shot = |h: &mut Harness<Kalka>, n: &str| {
        if let Ok(dir) = std::env::var("KALKA_SHOTS") {
            h.shot(&format!("{dir}/export-{n}.png"))
        }
    };
    calm(&mut h);
    shot(&mut h, "page");
    let e = &mut h.app.now_mut().edit;
    let card = e.doc.walk(e.body()).find(|i| e.doc.layer_name(*i) == "Card").unwrap();
    e.pick([card]);
    calm(&mut h);
    shot(&mut h, "none");
    let press = |h: &mut Harness<Kalka>, tip: &str| {
        let at = h.tipped(tip).unwrap().center();
        h.click(at.0, at.1)
    };
    // No file yet: all of them are offered.
    press(&mut h, "Add an export");
    calm(&mut h);
    shot(&mut h, "first");
    assert!(h.sees("Choose a format") && h.sees("PPTX") && h.sees("290 × 160"));
    h.click_text("PNG");
    press(&mut h, "Add an export");
    press(&mut h, "Add an export");
    calm(&mut h);
    assert!(h.sees("Export Card") && h.sees("1x") && h.sees("2x") && h.sees("4x"));
    assert!(h.sees("1160 × 640") && h.sees("3 files in Untitled.zip"));
    h.click_text("PNG");
    h.frame();
    shot(&mut h, "formats");
    h.click_text("HTML");
    calm(&mut h);
    shot(&mut h, "section");
    press(&mut h, "More options");
    calm(&mut h);
    assert!(h.sees("Images inside the file") && h.sees("Web page"));
    h.click_text("Images inside the file");
    // The Design panel keeps one line of it.
    press(&mut h, "Back to design");
    calm(&mut h);
    shot(&mut h, "line");
    h.click_text("PNG 1x, PNG 2x, HTML");
    // The panel stays, and follows what is picked.
    let e = &mut h.app.now_mut().edit;
    let all: Vec<_> = e.doc.layers(e.body()).collect();
    e.pick(all);
    calm(&mut h);
    assert!(h.sees("640 × 480") && h.sees("Choose a format"));
    assert!(!h.sees("Position"));
}
